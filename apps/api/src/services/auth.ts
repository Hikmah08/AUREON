import crypto from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { getConfig } from "../config/env.js";
import { UnauthorizedError, ValidationError } from "../utils/errors.js";
import { dbQuery, isDatabaseConfigured } from "../db/pool.js";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");

interface MemoryChallenge {
  walletAddress: string;
  nonce: string;
  message: string;
  expiresAt: number;
  used: boolean;
}

const memoryChallenges = new Map<string, MemoryChallenge>();

function getSigningSecret(): string {
  const configured = getConfig().AUTH_TOKEN_SECRET;
  if (configured && configured.length >= 16) {
    return configured;
  }
  // Safe dev/test ephemeral secret (never reused across restarts).
  // Production startup enforces AUTH_TOKEN_SECRET >= 32 chars in config/env.ts.
  return EPHEMERAL_SECRET;
}

export interface SessionPayload {
  sub: string; // Stellar public key (G...)
  iat: number;
  exp: number;
  network: string;
}

export async function createWalletChallenge(walletAddress: string): Promise<{
  walletAddress: string;
  nonce: string;
  message: string;
  expiresAt: string;
}> {
  const nonce = crypto.randomBytes(24).toString("hex");
  const expiresAtDate = new Date(Date.now() + CHALLENGE_TTL_MS);
  const expiresAt = expiresAtDate.toISOString();
  const network = getConfig().STELLAR_NETWORK;

  const message = [
    "AUREON Authentication Challenge",
    `Network: ${network}`,
    `Address: ${walletAddress}`,
    `Nonce: ${nonce}`,
    `Expires: ${expiresAt}`,
    "Signing this message verifies wallet ownership without initiating any on-chain transaction.",
  ].join("\n");

  if (isDatabaseConfigured()) {
    await dbQuery(
      `INSERT INTO wallet_challenges (wallet_address, nonce, message, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [walletAddress, nonce, message, expiresAt],
    );
    return { walletAddress, nonce, message, expiresAt };
  }

  // Prune expired entries occasionally
  const now = Date.now();
  for (const [key, item] of memoryChallenges.entries()) {
    if (item.expiresAt < now || item.used) {
      memoryChallenges.delete(key);
    }
  }

  memoryChallenges.set(nonce, {
    walletAddress,
    nonce,
    message,
    expiresAt: expiresAtDate.getTime(),
    used: false,
  });

  return { walletAddress, nonce, message, expiresAt };
}

export function verifyStellarSignature(
  walletAddress: string,
  message: string,
  signatureBase64: string,
): boolean {
  try {
    const keypair = Keypair.fromPublicKey(walletAddress);
    const sigBuffer = Buffer.from(signatureBase64, "base64");
    if (sigBuffer.length !== 64) return false;
    return keypair.verify(Buffer.from(message, "utf8"), sigBuffer);
  } catch {
    return false;
  }
}

export function signSessionToken(walletAddress: string): {
  token: string;
  expiresAt: string;
  payload: SessionPayload;
} {
  const config = getConfig();
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + config.AUTH_TOKEN_TTL_SECONDS;
  const payload: SessionPayload = {
    sub: walletAddress,
    iat,
    exp,
    network: config.STELLAR_NETWORK,
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");

  return {
    token: `${encoded}.${signature}`,
    expiresAt: new Date(exp * 1000).toISOString(),
    payload,
  };
}

export function verifySessionToken(token: string): SessionPayload {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new UnauthorizedError("Malformed authentication token.");
  }

  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new UnauthorizedError("Invalid authentication token signature.");
  }

  let payload: SessionPayload;
  try {
    payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as SessionPayload;
  } catch {
    throw new UnauthorizedError("Invalid authentication token payload.");
  }

  const now = Math.floor(Date.now() / 1000);
  if (
    !payload.sub ||
    !/^G[A-Z2-7]{55}$/.test(payload.sub) ||
    !payload.iat ||
    !payload.exp ||
    payload.exp <= now ||
    payload.network !== getConfig().STELLAR_NETWORK
  ) {
    throw new UnauthorizedError("Authentication token has expired.");
  }

  return payload;
}

export async function verifyWalletChallengeAndIssueToken(input: {
  walletAddress: string;
  nonce: string;
  signature: string;
}): Promise<{ token: string; expiresAt: string; walletAddress: string }> {
  let challengeMessage: string | null = null;
  let expiresAtMs = 0;

  if (isDatabaseConfigured()) {
    const res = await dbQuery<{
      id: string;
      wallet_address: string;
      message: string;
      expires_at: string;
      used_at: string | null;
    }>(
      `SELECT id, wallet_address, message, expires_at, used_at
       FROM wallet_challenges
       WHERE nonce = $1`,
      [input.nonce],
    );
    const row = res.rows[0];
    if (!row) {
      throw new UnauthorizedError("Challenge not found or expired.");
    }
    if (row.wallet_address !== input.walletAddress) {
      throw new ValidationError("Challenge nonce does not match wallet address.");
    }
    if (row.used_at) {
      throw new UnauthorizedError("Challenge nonce has already been used.");
    }
    expiresAtMs = new Date(row.expires_at).getTime();
    if (expiresAtMs <= Date.now()) {
      throw new UnauthorizedError("Challenge has expired. Request a new challenge.");
    }
    challengeMessage = row.message;
    const ok = verifyStellarSignature(
      input.walletAddress,
      challengeMessage,
      input.signature,
    );
    if (!ok) {
      throw new UnauthorizedError("Invalid Stellar wallet signature.");
    }
    const consumed = await dbQuery<{ id: string }>(
      `UPDATE wallet_challenges
       SET used_at = NOW()
       WHERE id = $1 AND used_at IS NULL
       RETURNING id`,
      [row.id],
    );
    if (consumed.rowCount !== 1) {
      throw new UnauthorizedError("Challenge nonce has already been used.");
    }
  }

  if (!challengeMessage) {
    const mem = memoryChallenges.get(input.nonce);
    if (!mem) {
      throw new UnauthorizedError("Challenge not found or expired.");
    }
    if (mem.walletAddress !== input.walletAddress) {
      throw new ValidationError("Challenge nonce does not match wallet address.");
    }
    if (mem.used) {
      throw new UnauthorizedError("Challenge nonce has already been used.");
    }
    if (mem.expiresAt <= Date.now()) {
      memoryChallenges.delete(input.nonce);
      throw new UnauthorizedError("Challenge has expired. Request a new challenge.");
    }
    const ok = verifyStellarSignature(
      input.walletAddress,
      mem.message,
      input.signature,
    );
    if (!ok) {
      throw new UnauthorizedError("Invalid Stellar wallet signature.");
    }
    mem.used = true;
    memoryChallenges.delete(input.nonce);
  }

  const { token, expiresAt } = signSessionToken(input.walletAddress);
  return { token, expiresAt, walletAddress: input.walletAddress };
}
