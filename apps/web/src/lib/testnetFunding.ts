export const FRIENDBOT_URL = "https://friendbot.stellar.org/";
export const FRIENDBOT_FUNDING_AMOUNT = "10,000";

export const CIRCLE_TESTNET_USDC_FAUCET_URL = "https://faucet.circle.com/";
export const STELLAR_TESTNET_WALLET_SETUP_DOCS_URL =
  "https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide#setting-up-a-testnet-wallet";
export const STELLAR_LAB_FUND_URL = "https://lab.stellar.org/account/fund";

// Verified on Stellar Testnet:
// - Stellar Expert maps this SAC to asset USDC-GBBD47...-1.
// - The issuer account (GBBD47...) reports home_domain centre.io on Horizon.
// - Stellar developer docs recommend Circle's Testnet Faucet for Stellar Testnet USDC.
export const CIRCLE_TESTNET_USDC_CONTRACT_ID =
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const CIRCLE_TESTNET_USDC_ISSUER =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const STELLAR_PUBLIC_KEY_PATTERN = /^G[A-Z2-7]{55}$/;

export function isValidStellarPublicKey(address: string): boolean {
  return STELLAR_PUBLIC_KEY_PATTERN.test(address.trim());
}

export function buildFriendbotUrl(address: string): string {
  return `${FRIENDBOT_URL}?addr=${encodeURIComponent(address.trim())}`;
}

export function isCircleTestnetUsdcContract(contractId: string): boolean {
  return contractId.trim() === CIRCLE_TESTNET_USDC_CONTRACT_ID;
}

export type FriendbotOutcome =
  | { status: "success"; hash: string | null; ledger: number | null }
  | { status: "already-funded"; detail: string | null }
  | { status: "error"; message: string };

function extractFriendbotDetail(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const candidate = body as Record<string, unknown>;
  for (const key of ["detail", "message", "error", "title"]) {
    const value = candidate[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return null;
}

export function classifyFriendbotFailure(
  status: number,
  body: unknown,
): Exclude<FriendbotOutcome, { status: "success" }> {
  const detail = extractFriendbotDetail(body);
  const normalized = (detail ?? "").toLowerCase();

  if (
    status === 400 &&
    (normalized.includes("already funded") ||
      normalized.includes("already exist") ||
      normalized.includes("already_exists") ||
      normalized.includes("op_already_exists"))
  ) {
    return { status: "already-funded", detail };
  }

  if (status === 429) {
    return {
      status: "error",
      message:
        "Friendbot is rate limiting requests right now. Wait a moment and try again, or open Friendbot directly.",
    };
  }

  return {
    status: "error",
    message: detail
      ? `Friendbot could not fund this address: ${detail}`
      : `Friendbot request failed with HTTP ${status}. Open Friendbot directly or try again later.`,
  };
}

function parseFriendbotSuccess(body: unknown): FriendbotOutcome {
  const record =
    body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const hash =
    typeof record.hash === "string" && record.hash.trim().length > 0
      ? record.hash.trim()
      : null;
  const ledger =
    typeof record.ledger === "number" && Number.isFinite(record.ledger)
      ? record.ledger
      : typeof record.ledger === "string" && /^\d+$/.test(record.ledger)
        ? Number(record.ledger)
        : null;
  return { status: "success", hash, ledger };
}

export interface FriendbotRequestOptions {
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export async function requestFriendbotFunding(
  address: string,
  options: FriendbotRequestOptions = {},
): Promise<FriendbotOutcome> {
  const trimmed = address.trim();
  if (!STELLAR_PUBLIC_KEY_PATTERN.test(trimmed)) {
    return {
      status: "error",
      message: "Connect a valid Stellar public address before requesting test XLM.",
    };
  }

  const fetcher = options.fetcher ?? globalThis.fetch;
  if (typeof fetcher !== "function") {
    return {
      status: "error",
      message: "This browser cannot request test XLM. Open Friendbot directly instead.",
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);

  try {
    const response = await fetcher(buildFriendbotUrl(trimmed), {
      method: "GET",
      signal: controller.signal,
    });

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    if (!response.ok) {
      return classifyFriendbotFailure(response.status, body);
    }
    return parseFriendbotSuccess(body);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "name" in error &&
      (error as { name?: unknown }).name === "AbortError"
    ) {
      return {
        status: "error",
        message:
          "Friendbot did not respond in time. Open Friendbot directly or try again.",
      };
    }
    return {
      status: "error",
      message:
        "Could not reach Friendbot. Check your connection and try again, or open Friendbot directly.",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
