import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getWalletReputationProfile } from "../services/reputation.js";
import { sendSuccess } from "../utils/response.js";
import { parseOrThrow, stellarAddressSchema } from "../utils/validation.js";

export async function reputationRoutes(app: FastifyInstance) {
  app.get("/reputation/:address", {
    schema: {
      tags: ["Reputation"],
      summary: "Retrieve factual, evidence-based performance history for a Stellar wallet",
    },
  }, async (request, reply) => {
    const { address } = parseOrThrow(
      z.object({ address: stellarAddressSchema }),
      request.params,
    );
    const profile = await getWalletReputationProfile(address);
    return sendSuccess(reply, profile);
  });
}
