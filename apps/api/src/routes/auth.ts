import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import {
  createWalletChallenge,
  verifyWalletChallengeAndIssueToken,
} from "../services/auth.js";
import { sendSuccess } from "../utils/response.js";
import { parseOrThrow, stellarPublicKeySchema } from "../utils/validation.js";

const challengeBodySchema = z.object({
  walletAddress: stellarPublicKeySchema,
});

const verifyBodySchema = z
  .object({
    walletAddress: stellarPublicKeySchema,
    nonce: z.string().min(16).max(128),
    signature: z.string().min(32).max(256).optional(),
    signedXdr: z.string().min(20).max(20000).optional(),
  })
  .refine((body) => Boolean(body.signature || body.signedXdr), {
    message: "Provide either signature (message signing) or signedXdr (challenge transaction).",
  });

export async function authRoutes(app: FastifyInstance) {
  app.post("/auth/challenge", {
    schema: { tags: ["Auth"], summary: "Request a nonce challenge to sign with a Stellar wallet" },
  }, async (request, reply) => {
    const body = parseOrThrow(challengeBodySchema, request.body);
    const challenge = await createWalletChallenge(body.walletAddress);
    return sendSuccess(reply, challenge);
  });

  app.post("/auth/verify", {
    schema: { tags: ["Auth"], summary: "Verify signed wallet challenge and issue a session token" },
  }, async (request, reply) => {
    const body = parseOrThrow(verifyBodySchema, request.body);
    const session = await verifyWalletChallengeAndIssueToken(body);
    return sendSuccess(reply, session);
  });

  app.get("/auth/me", {
    preHandler: [requireAuth],
    schema: { tags: ["Auth"], summary: "Inspect current authenticated wallet session" },
  }, async (request, reply) => {
    return sendSuccess(reply, {
      walletAddress: request.authUser!.sub,
      network: request.authUser!.network,
      issuedAt: new Date(request.authUser!.iat * 1000).toISOString(),
      expiresAt: new Date(request.authUser!.exp * 1000).toISOString(),
    });
  });
}
