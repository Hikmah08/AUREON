import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { getWalletReputationProfile } from "../services/reputation.js";
import { ForbiddenError } from "../utils/errors.js";
import { sendSuccess } from "../utils/response.js";
import { parseOrThrow, stellarAddressSchema } from "../utils/validation.js";

export async function reputationRoutes(app: FastifyInstance) {
  app.get("/reputation/:address", {
    preHandler: [requireAuth],
    schema: {
      tags: ["Reputation"],
      summary: "Retrieve factual, evidence-based performance history for the authenticated wallet",
    },
  }, async (request, reply) => {
    const { address } = parseOrThrow(
      z.object({ address: stellarAddressSchema }),
      request.params,
    );
    if (address !== request.authUser!.sub) {
      throw new ForbiddenError(
        "Authenticated wallet may only inspect its own reputation facts.",
      );
    }
    const profile = await getWalletReputationProfile(address);
    return sendSuccess(reply, profile);
  });
}
