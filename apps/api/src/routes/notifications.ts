import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import {
  listNotifications,
  markNotificationRead,
} from "../services/notifications.js";
import { sendSuccess } from "../utils/response.js";
import { parseOrThrow } from "../utils/validation.js";

export async function notificationRoutes(app: FastifyInstance) {
  app.get("/notifications", {
    preHandler: [requireAuth],
    schema: {
      tags: ["Notifications"],
      summary: "List notifications for the authenticated wallet",
    },
  }, async (request, reply) => {
    const query = parseOrThrow(
      z.object({
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
      request.query,
    );
    const result = await listNotifications(request.authUser!.sub, query.limit);
    return sendSuccess(reply, result, {
      meta: { unreadCount: result.unreadCount },
    });
  });

  app.post("/notifications/:id/read", {
    preHandler: [requireAuth],
    schema: {
      tags: ["Notifications"],
      summary: "Mark a notification as read for the authenticated wallet",
    },
  }, async (request, reply) => {
    const { id } = parseOrThrow(
      z.object({ id: z.string().uuid() }),
      request.params,
    );
    const notification = await markNotificationRead(id, request.authUser!.sub);
    return sendSuccess(reply, notification);
  });
}
