import type { FastifyRequest } from "fastify";
import { verifySessionToken, type SessionPayload } from "../services/auth.js";
import { UnauthorizedError } from "../utils/errors.js";

declare module "fastify" {
  interface FastifyRequest {
    authUser?: SessionPayload;
  }
}

function extractBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return null;
  }
  const token = header.slice("Bearer ".length).trim();
  return token.length > 0 ? token : null;
}

export async function authenticateOptional(request: FastifyRequest) {
  const token = extractBearerToken(request);
  if (!token) return;
  try {
    request.authUser = verifySessionToken(token);
  } catch {
    // Optional auth leaves authUser undefined on invalid/expired tokens
  }
}

export async function requireAuth(request: FastifyRequest) {
  const token = extractBearerToken(request);
  if (!token) {
    throw new UnauthorizedError(
      "Missing Authorization: Bearer <token> header. Sign a wallet challenge via /api/auth/challenge.",
    );
  }
  request.authUser = verifySessionToken(token);
}
