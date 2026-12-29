import type { FastifyInstance } from "fastify";
import { requireAuth } from "../middleware/auth.js";
import { z } from "zod";
import {
  getDeadlineOverview,
  processDueDeadlines,
} from "../services/deadlines.js";
import {
  getAccessibleChildWithParent,
  loadAccessibleOrderSet,
} from "../services/orderAccess.js";
import { sendSuccess } from "../utils/response.js";
import { parseOrThrow, positiveIntIdSchema } from "../utils/validation.js";

export async function deadlineRoutes(app: FastifyInstance) {
  app.get("/deadlines", {
    preHandler: [requireAuth],
    schema: { tags: ["Deadlines"], summary: "List accessible server-authoritative UTC deadlines and review timeouts" },
  }, async (request, reply) => {
    const query = parseOrThrow(
      z.object({ childId: positiveIntIdSchema.optional() }),
      request.query,
    );
    if (query.childId) {
      await getAccessibleChildWithParent(query.childId, request.authUser!.sub);
    }
    const overview = await getDeadlineOverview(query.childId);
    if (query.childId) {
      return sendSuccess(reply, overview);
    }
    const accessible = await loadAccessibleOrderSet(request.authUser!.sub);
    const ids = accessible.accessibleChildIds;
    return sendSuccess(reply, {
      ...overview,
      events: overview.events.filter((event) => ids.has(event.childOnchainId)),
      timeouts: overview.timeouts.filter((timeout) =>
        ids.has(timeout.childOnchainId),
      ),
    });
  });

  app.post("/deadlines/sweep", {
    preHandler: [requireAuth],
    schema: { tags: ["Deadlines"], summary: "Trigger idempotent UTC deadline and timeout sweep (authenticated)" },
  }, async (_request, reply) => {
    const result = await processDueDeadlines();
    return sendSuccess(reply, result);
  });
}
