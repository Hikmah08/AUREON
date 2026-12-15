import type { FastifyInstance } from "fastify";
import { getParent, getChild } from "../services/aureon.js";

export async function orderRoutes(app: FastifyInstance) {
  app.get<{ Params: { parentId: string } }>(
    "/parents/:parentId",
    async (request, reply) => {
      const id = Number(request.params.parentId);

      if (!Number.isSafeInteger(id) || id <= 0) {
        return reply.code(400).send({ error: "Invalid parent ID" });
      }

      try {
        const parent = await getParent(id);
        return { success: true, data: parent };
      } catch (error) {
        app.log.error(error);
        return reply.code(502).send({
          success: false,
          error: "Unable to retrieve parent order from Stellar",
        });
      }
    },
  );

  app.get<{ Params: { childId: string } }>(
    "/children/:childId",
    async (request, reply) => {
      const id = Number(request.params.childId);

      if (!Number.isSafeInteger(id) || id <= 0) {
        return reply.code(400).send({ error: "Invalid child ID" });
      }

      try {
        const child = await getChild(id);
        return { success: true, data: child };
      } catch (error) {
        app.log.error(error);
        return reply.code(502).send({
          success: false,
          error: "Unable to retrieve child order from Stellar",
        });
      }
    },
  );
}