import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { isDatabaseConfigured } from "../db/pool.js";
import {
  getAccessibleChildWithParent,
  loadAccessibleOrderSet,
} from "../services/orderAccess.js";
import {
  assignAgentToChildInDb,
  createAgentInDb,
  getAgentByIdFromDb,
  listAgentsFromDb,
  recordAuditLog,
  updateAgentInDb,
} from "../db/repositories.js";
import { requireAuth } from "../middleware/auth.js";
import { ForbiddenError, NotFoundError } from "../utils/errors.js";
import { buildPaginationMeta, sendSuccess } from "../utils/response.js";
import {
  paginationQuerySchema,
  parseOrThrow,
  positiveIntIdSchema,
  sanitizeText,
  stellarAddressSchema,
} from "../utils/validation.js";

const createAgentBodySchema = z.object({
  name: z.string().min(2).max(100),
  walletAddress: stellarAddressSchema,
  role: z.enum(["orchestrator", "provider", "approver", "validator", "external"]),
  description: z.string().max(500).optional(),
  endpointUrl: z.string().url().optional(),
  a2aCardUrl: z.string().url().optional(),
  capabilities: z.array(z.string().min(2).max(80)).max(20).optional(),
});

const updateAgentBodySchema = z.object({
  name: z.string().min(2).max(100).optional(),
  status: z.enum(["active", "paused", "retired"]).optional(),
  description: z.string().max(500).nullable().optional(),
  endpointUrl: z.string().url().nullable().optional(),
  capabilities: z.array(z.string().min(2).max(80)).max(20).optional(),
});

export async function agentRoutes(app: FastifyInstance) {
  /**
   * Lists registered agents from PostgreSQL when configured, and ALSO discovers
   * real on-chain participant addresses (owners, approvers, providers) from Soroban state.
   */
  app.get("/agents", {
    preHandler: [requireAuth],
    schema: { tags: ["Agents"], summary: "List registered agents and accessible on-chain participants" },
  }, async (request, reply) => {
    const query = parseOrThrow(
      paginationQuerySchema.extend({
        role: z.string().optional(),
        status: z.string().optional(),
      }),
      request.query,
    );

    const accessible = await loadAccessibleOrderSet(request.authUser!.sub);
    const visibleParentIds = new Set<number>([
      ...accessible.ownedParents.map((parent) => parent.id),
      ...accessible.accessibleChildren.map((child) => child.parent_id),
    ]);
    const parents = accessible.allParents.filter((parent) =>
      visibleParentIds.has(parent.id),
    );
    const children = accessible.accessibleChildren;

    const participantMap = new Map<
      string,
      {
        wallet_address: string;
        roles: Set<string>;
        parent_ids: number[];
        child_ids: number[];
        settled_by_asset: Record<"USDC" | "XLM", bigint>;
      }
    >();

    const touch = (address: string, role: string) => {
      let entry = participantMap.get(address);
      if (!entry) {
        entry = {
          wallet_address: address,
          roles: new Set(),
          parent_ids: [],
          child_ids: [],
          settled_by_asset: { USDC: 0n, XLM: 0n },
        };
        participantMap.set(address, entry);
      }
      entry.roles.add(role);
      return entry;
    };

    for (const p of parents) {
      touch(p.owner, "owner").parent_ids.push(p.id);
      touch(p.approver, "approver").parent_ids.push(p.id);
    }
    for (const c of children) {
      const entry = touch(c.provider, "provider");
      entry.child_ids.push(c.id);
      entry.settled_by_asset[c.asset_code] += BigInt(c.settled_amount);
    }

    const onchainParticipants = Array.from(participantMap.values()).map((entry) => ({
      wallet_address: entry.wallet_address,
      roles: Array.from(entry.roles),
      parent_ids: Array.from(new Set(entry.parent_ids)),
      child_ids: Array.from(new Set(entry.child_ids)),
      settled_amount_stroops: entry.settled_by_asset.USDC.toString(),
      settled_by_asset: {
        USDC: entry.settled_by_asset.USDC.toString(),
        XLM: entry.settled_by_asset.XLM.toString(),
      },
      source: "stellar-soroban" as const,
    }));

    let registeredAgents: unknown[] = [];
    let total = 0;
    let dbAvailable = false;

    if (isDatabaseConfigured()) {
      // Persistence errors must surface instead of silently returning an empty registry.
      const res = await listAgentsFromDb({
        ...(query.role ? { role: query.role } : {}),
        ...(query.status ? { status: query.status } : {}),
        limit: query.limit,
        offset: (query.page - 1) * query.limit,
      });
      registeredAgents = res.items;
      total = res.total;
      dbAvailable = true;
    }

    return sendSuccess(
      reply,
      {
        registeredAgents,
        onchainParticipants,
        databaseAvailable: dbAvailable,
      },
      { meta: buildPaginationMeta(query.page, query.limit, total) },
    );
  });

  app.post("/agents", {
    preHandler: [requireAuth],
    schema: { tags: ["Agents"], summary: "Register a new agent (requires wallet auth)" },
  }, async (request, reply) => {
    const body = parseOrThrow(createAgentBodySchema, request.body);
    const agent = await createAgentInDb({
      name: sanitizeText(body.name, 100),
      walletAddress: body.walletAddress,
      role: body.role,
      description: body.description ? sanitizeText(body.description, 500) : null,
      endpointUrl: body.endpointUrl ?? null,
      a2aCardUrl: body.a2aCardUrl ?? null,
      capabilities: body.capabilities ?? [],
      createdBy: request.authUser?.sub ?? null,
    });

    await recordAuditLog({
      actorAddress: request.authUser?.sub ?? null,
      action: "register_agent",
      resourceType: "agent",
      resourceId: agent.id,
      requestId: request.id,
      ipAddress: request.ip,
      details: { name: agent.name, walletAddress: agent.wallet_address, role: agent.role },
    });

    return sendSuccess(reply, agent, { statusCode: 201 });
  });

  app.get("/agents/:id", {
    schema: { tags: ["Agents"], summary: "Get registered agent by UUID" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const agent = await getAgentByIdFromDb(id);
    if (!agent) throw new NotFoundError("Agent not found.");
    return sendSuccess(reply, agent);
  });

  app.patch("/agents/:id", {
    preHandler: [requireAuth],
    schema: { tags: ["Agents"], summary: "Update agent profile (requires wallet auth)" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const body = parseOrThrow(updateAgentBodySchema, request.body);

    const existing = await getAgentByIdFromDb(id);
    if (!existing) throw new NotFoundError("Agent not found.");
    if (existing.created_by !== request.authUser!.sub) {
      throw new ForbiddenError("Only the wallet that registered this agent may update it.");
    }

    const updated = await updateAgentInDb(id, {
      ...(body.name !== undefined ? { name: sanitizeText(body.name, 100) } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.description !== undefined
        ? { description: body.description ? sanitizeText(body.description, 500) : null }
        : {}),
      ...(body.endpointUrl !== undefined ? { endpointUrl: body.endpointUrl } : {}),
      ...(body.capabilities !== undefined ? { capabilities: body.capabilities } : {}),
    });

    if (!updated) throw new NotFoundError("Agent not found.");
    return sendSuccess(reply, updated);
  });

  app.post("/agents/:id/assign", {
    preHandler: [requireAuth],
    schema: { tags: ["Agents"], summary: "Associate an agent profile with a child order" },
  }, async (request, reply) => {
    const { id } = parseOrThrow(z.object({ id: z.string().uuid() }), request.params);
    const { childId } = parseOrThrow(z.object({ childId: positiveIntIdSchema }), request.body);
    const agent = await getAgentByIdFromDb(id);
    if (!agent) throw new NotFoundError("Agent not found.");
    if (agent.created_by !== request.authUser!.sub) {
      throw new ForbiddenError("Only the wallet that registered this agent may assign it.");
    }
    const { parent } = await getAccessibleChildWithParent(
      childId,
      request.authUser!.sub,
    );
    if (parent.owner !== request.authUser!.sub) {
      throw new ForbiddenError(
        "Only the parent order owner may assign an agent to this child order.",
      );
    }
    await assignAgentToChildInDb(childId, id);
    return sendSuccess(reply, { agentId: id, childId, assigned: true });
  });

  app.get("/agents/:address/activity", {
    preHandler: [requireAuth],
    schema: { tags: ["Agents"], summary: "Get on-chain activity for the authenticated wallet" },
  }, async (request, reply) => {
    const { address } = parseOrThrow(z.object({ address: stellarAddressSchema }), request.params);
    if (address !== request.authUser!.sub) {
      throw new ForbiddenError(
        "Authenticated wallet may only inspect its own order activity.",
      );
    }
    const accessible = await loadAccessibleOrderSet(address);
    const ownedParents = accessible.allParents.filter((p) => p.owner === address);
    const approvedParents = accessible.allParents.filter((p) => p.approver === address);
    const assignedChildren = accessible.accessibleChildren.filter(
      (c) => c.provider === address,
    );

    return sendSuccess(reply, {
      address,
      ownedParents,
      approvedParents,
      assignedChildren,
    });
  });
}
