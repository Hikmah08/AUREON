import { z } from "zod";
import { getConfig } from "../config/env.js";
import {
  buildCreateChildTx,
  buildCreateParentTx,
  buildSubmitWorkTx,
  getChild,
  getParent,
  getParentWithChildren,
  getTransactionStatus,
  listChildren,
  listParents,
} from "../blockchain/aureon.js";
import { parseAmountToStroops } from "../utils/money.js";
import { ASSET_CODES } from "../utils/assets.js";
import { ForbiddenError, UnauthorizedError } from "../utils/errors.js";
import {
  assertChildParticipant,
  getAccessibleChildWithParent,
  getAccessibleParent,
  loadAccessibleOrderSet,
} from "./orderAccess.js";
import {
  positiveIntIdSchema,
  sha256HexSchema,
  stellarContractIdSchema,
  stellarPublicKeySchema,
  txHashSchema,
} from "../utils/validation.js";

export interface McpToolDefinition {
  name: string;
  description: string;
  requiresWalletSignature: boolean;
  inputSchema: Record<string, unknown>;
}

/**
 * MCP tool definitions strictly preserve financial authorization boundaries:
 * - Read tools execute directly against Soroban RPC.
 * - Mutating tools ONLY return unsigned, simulated XDR transactions.
 *   External AI agents CANNOT sign or broadcast autonomous financial transfers.
 */
export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "get_order",
    description:
      "Retrieve an authoritative on-chain parent or child order from the AUREON Soroban contract.",
    requiresWalletSignature: false,
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["parent", "child"] },
        id: { type: "integer", minimum: 1 },
      },
      required: ["type", "id"],
    },
  },
  {
    name: "list_orders",
    description: "List all indexed on-chain parent or child commercial orders.",
    requiresWalletSignature: false,
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["parent", "child"] },
        status: { type: "string" },
      },
      required: ["type"],
    },
  },
  {
    name: "check_budget",
    description:
      "Check available unallocated budget and escrow accounting for a parent order.",
    requiresWalletSignature: false,
    inputSchema: {
      type: "object",
      properties: {
        parent_id: { type: "integer", minimum: 1 },
      },
      required: ["parent_id"],
    },
  },
  {
    name: "check_approval_status",
    description:
      "Check deliverable submission, review, dispute, and settlement status for a child order.",
    requiresWalletSignature: false,
    inputSchema: {
      type: "object",
      properties: {
        child_id: { type: "integer", minimum: 1 },
      },
      required: ["child_id"],
    },
  },
  {
    name: "get_transaction_status",
    description: "Retrieve confirmation status and explorer link for a Stellar transaction hash.",
    requiresWalletSignature: false,
    inputSchema: {
      type: "object",
      properties: {
        tx_hash: { type: "string", pattern: "^[0-9a-f]{64}$" },
      },
      required: ["tx_hash"],
    },
  },
  {
    name: "prepare_create_parent",
    description:
      "Build an unsigned Soroban transaction XDR to create a commercial parent obligation. Must be signed by the owner wallet.",
    requiresWalletSignature: true,
    inputSchema: {
      type: "object",
      properties: {
        owner: { type: "string" },
        approver: { type: "string" },
        total_budget_usdc: { type: "string" },
        asset_code: { type: "string", enum: ["USDC", "XLM"] },
        asset_token_address: { type: "string" },
      },
      required: ["owner", "approver", "total_budget_usdc"],
    },
  },
  {
    name: "prepare_create_child",
    description:
      "Build an unsigned Soroban transaction XDR to delegate a child work order under a parent. Must be signed by the parent owner wallet.",
    requiresWalletSignature: true,
    inputSchema: {
      type: "object",
      properties: {
        parent_id: { type: "integer", minimum: 1 },
        source_account: { type: "string" },
        provider: { type: "string" },
        budget_usdc: { type: "string" },
      },
      required: ["parent_id", "source_account", "provider", "budget_usdc"],
    },
  },
  {
    name: "prepare_submit_evidence",
    description:
      "Build an unsigned Soroban transaction XDR to record a SHA-256 evidence hash on a child work order. Must be signed by the provider wallet.",
    requiresWalletSignature: true,
    inputSchema: {
      type: "object",
      properties: {
        child_id: { type: "integer", minimum: 1 },
        source_account: { type: "string" },
        evidence_hash: { type: "string", pattern: "^[0-9a-f]{64}$" },
      },
      required: ["child_id", "source_account", "evidence_hash"],
    },
  },
];

export async function executeMcpTool(
  name: string,
  args: Record<string, unknown>,
  viewerAddress?: string,
): Promise<unknown> {
  const requireViewer = () => {
    if (!viewerAddress) {
      throw new UnauthorizedError("Wallet authentication is required for this MCP tool.");
    }
    return viewerAddress;
  };

  switch (name) {
    case "get_order": {
      const schema = z.object({
        type: z.enum(["parent", "child"]),
        id: positiveIntIdSchema,
      });
      const parsed = schema.parse(args);
      const viewer = requireViewer();
      if (parsed.type === "parent") {
        const parent = await getAccessibleParent(parsed.id, viewer);
        const bundle = await getParentWithChildren(parsed.id);
        return { ...parent, children: bundle.children };
      }
      const { child } = await getAccessibleChildWithParent(parsed.id, viewer);
      return child;
    }

    case "list_orders": {
      const schema = z.object({
        type: z.enum(["parent", "child"]),
        status: z.string().optional(),
      });
      const parsed = schema.parse(args);
      const viewer = requireViewer();
      const accessible = await loadAccessibleOrderSet(viewer);
      const items =
        parsed.type === "parent"
          ? accessible.ownedParents
          : accessible.accessibleChildren;
      return parsed.status
        ? items.filter((item) => item.status.toLowerCase() === parsed.status!.toLowerCase())
        : items;
    }

    case "check_budget": {
      const { parent_id } = z.object({ parent_id: positiveIntIdSchema }).parse(args);
      const parent = await getAccessibleParent(parent_id, requireViewer());
      return {
        parent_id: parent.id,
        status: parent.status,
        asset_code: parent.asset_code,
        asset_token_address: parent.asset_token_address,
        total_budget_usdc: parent.total_budget_usdc,
        funded_amount_usdc: parent.funded_amount_usdc,
        allocated_budget_usdc: parent.allocated_budget_usdc,
        unallocated_budget_usdc: parent.unallocated_budget_usdc,
        settled_amount_usdc: parent.settled_amount_usdc,
        refunded_amount_usdc: parent.refunded_amount_usdc,
        remaining_escrow_usdc: parent.remaining_escrow_usdc,
        open_child_count: parent.open_child_count,
      };
    }

    case "check_approval_status": {
      const { child_id } = z.object({ child_id: positiveIntIdSchema }).parse(args);
      const { child, parent } = await getAccessibleChildWithParent(
        child_id,
        requireViewer(),
      );
      assertChildParticipant(child, parent, viewerAddress!);
      return {
        child_id: child.id,
        parent_id: child.parent_id,
        asset_code: child.asset_code,
        asset_token_address: child.asset_token_address,
        status: child.status,
        submission_count: child.submission_count,
        evidence_hash: child.evidence_hash,
        rejection_reason: child.rejection_reason,
        dispute_reason: child.dispute_reason,
        dispute_resolution: child.dispute_resolution_label,
        settled_amount_usdc: child.settled_amount_usdc,
      };
    }

    case "get_transaction_status": {
      requireViewer();
      const { tx_hash } = z.object({ tx_hash: txHashSchema }).parse(args);
      return getTransactionStatus(tx_hash);
    }

    case "prepare_create_parent": {
      const viewer = requireViewer();
      const parsed = z
        .object({
          owner: stellarPublicKeySchema,
          approver: stellarPublicKeySchema,
          total_budget_usdc: z.string(),
          asset_code: z.enum(ASSET_CODES).optional(),
          asset_token_address: stellarContractIdSchema.optional(),
        })
        .parse(args);
      if (parsed.owner !== viewer) {
        throw new ForbiddenError("Authenticated wallet must match the parent owner.");
      }
      return buildCreateParentTx({
        owner: parsed.owner,
        approver: parsed.approver,
        totalBudgetStroops: parseAmountToStroops(parsed.total_budget_usdc),
        ...(parsed.asset_code ? { assetCode: parsed.asset_code } : {}),
        ...(parsed.asset_token_address
          ? { assetTokenAddress: parsed.asset_token_address }
          : {}),
      });
    }

    case "prepare_create_child": {
      const viewer = requireViewer();
      const parsed = z
        .object({
          parent_id: positiveIntIdSchema,
          source_account: stellarPublicKeySchema,
          provider: stellarPublicKeySchema,
          budget_usdc: z.string(),
        })
        .parse(args);
      if (parsed.source_account !== viewer) {
        throw new ForbiddenError("Authenticated wallet must match the parent owner.");
      }
      await getAccessibleParent(parsed.parent_id, viewer);
      return buildCreateChildTx({
        parentId: parsed.parent_id,
        sourceAccount: parsed.source_account,
        provider: parsed.provider,
        budgetStroops: parseAmountToStroops(parsed.budget_usdc),
      });
    }

    case "prepare_submit_evidence": {
      const viewer = requireViewer();
      const parsed = z
        .object({
          child_id: positiveIntIdSchema,
          source_account: stellarPublicKeySchema,
          evidence_hash: sha256HexSchema,
        })
        .parse(args);
      const { child } = await getAccessibleChildWithParent(parsed.child_id, viewer);
      if (child.provider !== viewer || parsed.source_account !== viewer) {
        throw new ForbiddenError("Authenticated wallet must match the child provider.");
      }
      return buildSubmitWorkTx({
        childId: parsed.child_id,
        sourceAccount: parsed.source_account,
        evidenceHashHex: parsed.evidence_hash,
      });
    }

    default:
      throw new Error(`Unknown MCP tool: ${name}`);
  }
}

export function buildA2AAgentCard() {
  const config = getConfig();
  return {
    name: "AUREON Transaction Assurance Layer",
    description:
      "Autonomous agent transaction assurance infrastructure on Stellar Soroban. Exposes commercial obligation discovery, budget checks, evidence submission preparation, and settlement tracking without holding signing keys.",
    url: config.PUBLIC_API_URL,
    version: "1.0.0",
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    authentication: {
      schemes: ["stellar-ed25519-challenge"],
    },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      {
        id: "discover-work",
        name: "Discover Available Work Orders",
        description: "List active delegated child work orders awaiting deliverables.",
      },
      {
        id: "check-budget",
        name: "Inspect Escrow & Budget",
        description: "Verify funded escrow and unallocated budget for a parent obligation.",
      },
      {
        id: "prepare-submission",
        name: "Prepare Evidence Submission",
        description:
          "Generate an unsigned Soroban transaction XDR referencing a SHA-256 deliverable hash.",
      },
      {
        id: "track-settlement",
        name: "Track Settlement & Disputes",
        description: "Query authoritative approval, dispute, settlement, and refund states.",
      },
    ],
    network: {
      stellar: config.STELLAR_NETWORK,
      contractId: config.STELLAR_CONTRACT_ID,
      assetContractId: config.STELLAR_USDC_CONTRACT_ID,
      xlmContractId: config.STELLAR_XLM_CONTRACT_ID,
      assetContractIds: {
        USDC: config.STELLAR_USDC_CONTRACT_ID,
        XLM: config.STELLAR_XLM_CONTRACT_ID,
      },
    },
    endpoints: {
      mcp: `${config.PUBLIC_API_URL}/api/mcp`,
      a2aTasks: `${config.PUBLIC_API_URL}/api/a2a/tasks`,
      openapi: `${config.PUBLIC_API_URL}/docs`,
    },
    securityPolicy:
      "All state-changing financial operations require explicit wallet signature authorization matching the Soroban contract role.",
  };
}
