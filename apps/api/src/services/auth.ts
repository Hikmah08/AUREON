import crypto from "node:crypto";
import {
  Account,
  Keypair,
  Memo,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { getConfig } from "../config/env.js";
import { UnauthorizedError, ValidationError } from "../utils/errors.js";
import { dbQuery, isDatabaseConfigured } from "../db/pool.js";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
const SEP53_PREFIX = "Stellar Signed Message:\n";
const CHALLENGE_OP_NAME = "aureon_auth";
const CHALLENGE_MEMO = "AUREON authentication";

interface ChallengeDescriptor {
  walletAddress: string;
  nonce: string;
  message: string;
  expiresAt: string;
  transactionXdr: string;
}

/**
 * Builds a zero-value Stellar transaction challenge for wallets that can sign
 * transactions but not arbitrary messages (for example Albedo/Rabet). The
 * transaction cannot be executed (sequence "0" and no funds move); it only
 * proves ownership of the wallet key for the exact nonce and expiry.
 */
export function buildChallengeTransactionXdr(
  walletAddress: string,
  nonce: string,
  expiresAtIso: string,
): string {
  const config = getConfig();
  const maxTime = Math.floor(new Date(expiresAtIso).getTime() / 1000);
  const account = new Account(walletAddress, "0");
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: config.STELLAR_NETWORK_PASSPHRASE,
    timebounds: { minTime: 0, maxTime },
  })
    .addOperation(
      Operation.manageData({
        name: CHALLENGE_OP_NAME,
        value: nonce,
        source: walletAddress,
      }),
    )
    .addMemo(Memo.text(CHALLENGE_MEMO))
    .build();
  return tx.toXDR();
}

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

export async function createWalletChallenge(walletAddress: string): Promise<ChallengeDescriptor> {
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
  const transactionXdr = buildChallengeTransactionXdr(walletAddress, nonce, expiresAt);

  if (isDatabaseConfigured()) {
    await dbQuery(
      `INSERT INTO wallet_challenges (wallet_address, nonce, message, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [walletAddress, nonce, message, expiresAt],
    );
    return { walletAddress, nonce, message, expiresAt, transactionXdr };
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

  return { walletAddress, nonce, message, expiresAt, transactionXdr };
}

/**
 * Verifies a wallet signature over the challenge message.
 * SEP-53 (used by Varial/Freighter and other wallets) signs the SHA-256 hash
 * of "Stellar Signed Message:\n" + UTF-8(message). For backward compatibility
 * we also accept the legacy raw UTF-8 and unhashed-prefixed signatures.
 */
export function verifyStellarSignature(
  walletAddress: string,
  message: string,
  signatureBase64: string,
): boolean {
  try {
    const keypair = Keypair.fromPublicKey(walletAddress);
    const sigBuffer = Buffer.from(signatureBase64, "base64");
    if (sigBuffer.length !== 64) return false;
    const rawBytes = Buffer.from(message, "utf8");
    const sep53Prefixed = Buffer.concat([
      Buffer.from(SEP53_PREFIX, "utf8"),
      rawBytes,
    ]);
    const sep53Hash = crypto.createHash("sha256").update(sep53Prefixed).digest();
    if (keypair.verify(sep53Hash, sigBuffer)) return true;
    if (keypair.verify(rawBytes, sigBuffer)) return true;
    return keypair.verify(sep53Prefixed, sigBuffer);
  } catch {
    return false;
  }
}

function utf8Value(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return Buffer.from(value).toString("utf8");
  if (
    value &&
    typeof value === "object" &&
    "toXdr" in value &&
    typeof (value as { toXdr?: unknown }).toXdr === "function"
  ) {
    return Buffer.from(
      (value as { toXdr: (format: "raw") => Uint8Array }).toXdr("raw"),
    ).toString("utf8");
  }
  return null;
}

/**
 * Verifies a signed challenge transaction produced by wallets that cannot sign
 * arbitrary messages. The transaction must match the exact challenge structure
 * (source, nonce operation, expiry memo/timebounds) and carry a valid signature
 * from the wallet address.
 */
export function verifyChallengeTransactionSignature(params: {
  walletAddress: string;
  nonce: string;
  expiresAt: string;
  signedXdr: string;
}): boolean {
  try {
    const config = getConfig();
    const tx = TransactionBuilder.fromXDR(
      params.signedXdr,
      config.STELLAR_NETWORK_PASSPHRASE,
    );
    if ("innerTransaction" in tx) return false;
    if (tx.source !== params.walletAddress) return false;
    if (tx.operations.length !== 1) return false;

    const op = tx.operations[0];
    if (!op || op.type !== "manageData") return false;
    if (op.source !== params.walletAddress) return false;
    if (op.name !== CHALLENGE_OP_NAME) return false;
    if (utf8Value(op.value) !== params.nonce) return false;
    if (tx.memo.type !== "text" || utf8Value(tx.memo.value) !== CHALLENGE_MEMO) {
      return false;
    }

    const expectedMaxTime = Math.floor(new Date(params.expiresAt).getTime() / 1000);
    if (!tx.timeBounds || Number(tx.timeBounds.maxTime) !== expectedMaxTime) {
      return false;
    }

    const keypair = Keypair.fromPublicKey(params.walletAddress);
    const txHash = tx.hash();
    return tx.signatures.some((sig) => {
      try {
        const rawSignature = Buffer.from(sig.signature.toXdrObject());
        return keypair.verify(txHash, rawSignature);
      } catch {
        return false;
      }
    });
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

export interface VerifyChallengeInput {
  walletAddress: string;
  nonce: string;
  signature?: string | undefined;
  signedXdr?: string | undefined;
}

function verifyChallengeProof(
  input: VerifyChallengeInput,
  challengeMessage: string,
  expiresAtMs: number,
): boolean {
  if (input.signature) {
    return verifyStellarSignature(input.walletAddress, challengeMessage, input.signature);
  }
  if (input.signedXdr) {
    return verifyChallengeTransactionSignature({
      walletAddress: input.walletAddress,
      nonce: input.nonce,
      expiresAt: new Date(expiresAtMs).toISOString(),
      signedXdr: input.signedXdr,
    });
  }
  return false;
}

export async function verifyWalletChallengeAndIssueToken(
  input: VerifyChallengeInput,
): Promise<{ token: string; expiresAt: string; walletAddress: string }> {
  if (!input.signature && !input.signedXdr) {
    throw new ValidationError(
      "Provide either a message signature or a signed challenge transaction.",
    );
  }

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
    if (!verifyChallengeProof(input, challengeMessage, expiresAtMs)) {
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
    if (!verifyChallengeProof(input, mem.message, mem.expiresAt)) {
      throw new UnauthorizedError("Invalid Stellar wallet signature.");
    }
    mem.used = true;
    memoryChallenges.delete(input.nonce);
  }

  const { token, expiresAt } = signSessionToken(input.walletAddress);
  return { token, expiresAt, walletAddress: input.walletAddress };
}
