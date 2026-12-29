import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { loadAccessibleOrderSet } from "../services/orderAccess.js";
import {
  buildA2AAgentCard,
  executeMcpTool,
  MCP_TOOLS,
} from "../services/interop.js";
import { sendError, sendSuccess } from "../utils/response.js";
import { parseOrThrow } from "../utils/validation.js";

const mcpJsonRpcSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

export async function interopRoutes(app: FastifyInstance) {
  // List MCP tools
  app.get("/mcp/tools", {
    schema: { tags: ["Interoperability"], summary: "List available AUREON MCP tools" },
  }, async (_request, reply) => {
    return sendSuccess(reply, {
      protocol: "mcp",
      version: "2024-11-05",
      tools: MCP_TOOLS,
      authorizationPolicy:
        "Read-only tools query Soroban directly. Write tools return unsigned XDR only and never autonomously sign transactions.",
    });
  });

  // Minimal MCP JSON-RPC 2.0 endpoint
  app.post("/mcp", {
    schema: { tags: ["Interoperability"], summary: "Invoke MCP JSON-RPC 2.0 methods (tools/list, tools/call)" },
  }, async (request, reply) => {
    const rpcReq = parseOrThrow(mcpJsonRpcSchema, request.body, "Invalid MCP JSON-RPC request");
    const id = rpcReq.id ?? null;

    if (rpcReq.method === "initialize") {
      return reply.send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          serverInfo: { name: "aureon-mcp-server", version: "1.0.0" },
          capabilities: { tools: {} },
        },
      });
    }

    if (rpcReq.method === "tools/list") {
      return reply.send({
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS },
      });
    }

    if (rpcReq.method === "tools/call") {
      await requireAuth(request);
      const toolName = String(rpcReq.params?.name ?? "");
      const toolArgs = (rpcReq.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const output = await executeMcpTool(toolName, toolArgs, request.authUser?.sub);
        return reply.send({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
            structuredContent: output,
          },
        });
      } catch (error) {
        return reply.code(400).send({
          jsonrpc: "2.0",
          id,
          error: {
            code: -32602,
            message: error instanceof Error ? error.message : "MCP tool execution failed.",
          },
        });
      }
    }

    return sendError(reply, 400, "MCP_METHOD_NOT_FOUND", `Unsupported MCP method: ${rpcReq.method}`);
  });

  // A2A task discovery endpoint (authenticated and scoped to accessible orders)
  app.get("/a2a/tasks", {
    preHandler: [requireAuth],
    schema: { tags: ["Interoperability"], summary: "Discover accessible delegated work orders in A2A task format" },
  }, async (request, reply) => {
    const query = parseOrThrow(
      z.object({
        status: z.string().optional(),
        provider: z.string().optional(),
      }),
      request.query,
    );

    let children = (await loadAccessibleOrderSet(request.authUser!.sub))
      .accessibleChildren;
    if (query.status) {
      children = children.filter(
        (c) => c.status.toLowerCase() === query.status!.toLowerCase(),
      );
    }
    if (query.provider) {
      children = children.filter((c) => c.provider === query.provider);
    }

    const tasks = children.map((child) => ({
      id: `aureon-child-${child.id}`,
      parentId: `aureon-parent-${child.parent_id}`,
      status: {
        state:
          child.status === "Settled"
            ? "completed"
            : child.status === "Cancelled"
              ? "canceled"
              : child.status === "Disputed"
                ? "input-required"
                : child.status === "Rejected"
                  ? "failed"
                  : child.status === "Submitted"
                    ? "working"
                    : "submitted",
        onchainStatus: child.status,
      },
      provider: child.provider,
      budgetUsdc: child.budget_usdc,
      assetCode: child.asset_code,
      assetTokenAddress: child.asset_token_address,
      evidenceHash: child.evidence_hash,
      submissionCount: child.submission_count,
      rejectionReason: child.rejection_reason,
      disputeReason: child.dispute_reason,
      disputeResolution: child.dispute_resolution_label,
    }));

    return sendSuccess(reply, {
      agentCard: buildA2AAgentCard(),
      tasks,
    });
  });
}

export async function wellKnownRoutes(app: FastifyInstance) {
  app.get("/.well-known/agent.json", async (_request, reply) => {
    return reply.send(buildA2AAgentCard());
  });
}
