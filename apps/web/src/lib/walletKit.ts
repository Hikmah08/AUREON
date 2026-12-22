import type { ModuleInterface, Networks } from "@creit.tech/stellar-wallets-kit/types";

const EXPECTED_NETWORK_PASSPHRASE =
  process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE ||
  "Test SDF Network ; September 2015";

export const WALLET_STORAGE_KEY = "aureon.wallet.provider";
export const DEFAULT_WALLET_ID = "varial";

export interface WalletOption {
  id: string;
  name: string;
  description: string;
  url: string;
  icon: string;
  isAvailable: boolean;
  kind: "extension" | "web";
}

interface WalletMeta {
  name: string;
  description: string;
  kind: WalletOption["kind"];
}

const WALLET_META: Record<string, WalletMeta> = {
  varial: {
    name: "Freighter / Varial",
    description: "Freighter browser extension (now powered by the Varial SDK).",
    kind: "extension",
  },
  lobstr: {
    name: "LOBSTR",
    description: "LOBSTR browser extension signer.",
    kind: "extension",
  },
  xbull: {
    name: "xBull",
    description: "xBull browser extension or web wallet.",
    kind: "web",
  },
  albedo: {
    name: "Albedo",
    description: "Web signer — approves requests in an Albedo popup window.",
    kind: "web",
  },
  rabet: {
    name: "Rabet",
    description: "Rabet browser extension wallet.",
    kind: "extension",
  },
  hana: {
    name: "Hana Wallet",
    description: "Hana Wallet browser extension.",
    kind: "extension",
  },
  BitgetWallet: {
    name: "Bitget Wallet",
    description: "Bitget Wallet browser extension.",
    kind: "extension",
  },
  onekey: {
    name: "OneKey",
    description: "OneKey browser extension wallet.",
    kind: "extension",
  },
  klever: {
    name: "Klever",
    description: "Klever browser extension wallet.",
    kind: "extension",
  },
  cactuslink: {
    name: "Cactus Link",
    description: "Cactus Link browser extension wallet.",
    kind: "extension",
  },
  scopuly: {
    name: "Scopuly",
    description: "Scopuly browser extension wallet.",
    kind: "extension",
  },
};

const SUPPORTED_WALLET_IDS = Object.keys(WALLET_META);

export function isSupportedWalletId(id: string): boolean {
  return SUPPORTED_WALLET_IDS.includes(id);
}

export function walletDisplayName(id: string): string {
  return WALLET_META[id]?.name ?? id;
}

export function getStoredWalletId(): string {
  if (typeof window === "undefined") return DEFAULT_WALLET_ID;
  const stored = window.localStorage.getItem(WALLET_STORAGE_KEY);
  return stored && isSupportedWalletId(stored) ? stored : DEFAULT_WALLET_ID;
}

export function storeWalletId(id: string): void {
  if (typeof window === "undefined") return;
  if (isSupportedWalletId(id)) {
    window.localStorage.setItem(WALLET_STORAGE_KEY, id);
  }
}

export interface WalletConnection {
  address: string;
  walletId: string;
  walletName: string;
  network: string | null;
  networkPassphrase: string | null;
}

type KitSdk = typeof import("@creit.tech/stellar-wallets-kit/sdk");

interface LoadedKit {
  kit: KitSdk["StellarWalletsKit"];
  modules: ModuleInterface[];
}

let kitPromise: Promise<LoadedKit> | null = null;

async function loadKit(): Promise<LoadedKit> {
  if (typeof window === "undefined") {
    throw new Error("Stellar wallets are only available in the browser.");
  }
  if (!kitPromise) {
    kitPromise = (async () => {
      const [sdk, types, varial, lobstr, xbull, albedo, rabet, hana, bitget, onekey, klever, cactuslink, scopuly] =
        await Promise.all([
          import("@creit.tech/stellar-wallets-kit/sdk"),
          import("@creit.tech/stellar-wallets-kit/types"),
          import("@creit.tech/stellar-wallets-kit/modules/varial"),
          import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
          import("@creit.tech/stellar-wallets-kit/modules/xbull"),
          import("@creit.tech/stellar-wallets-kit/modules/albedo"),
          import("@creit.tech/stellar-wallets-kit/modules/rabet"),
          import("@creit.tech/stellar-wallets-kit/modules/hana"),
          import("@creit.tech/stellar-wallets-kit/modules/bitget"),
          import("@creit.tech/stellar-wallets-kit/modules/onekey"),
          import("@creit.tech/stellar-wallets-kit/modules/klever"),
          import("@creit.tech/stellar-wallets-kit/modules/cactuslink"),
          import("@creit.tech/stellar-wallets-kit/modules/scopuly"),
        ]);
      const modules: ModuleInterface[] = [
        new varial.VarialModule(),
        new lobstr.LobstrModule(),
        new xbull.xBullModule(),
        new albedo.AlbedoModule(),
        new rabet.RabetModule(),
        new hana.HanaModule(),
        new bitget.BitgetModule(),
        new onekey.OneKeyModule(),
        new klever.KleverModule(),
        new cactuslink.CactusLinkModule(),
        new scopuly.ScopulyModule(),
      ];
      const stored = getStoredWalletId();
      const network = (Object.values(types.Networks) as string[]).includes(
        EXPECTED_NETWORK_PASSPHRASE,
      )
        ? (EXPECTED_NETWORK_PASSPHRASE as Networks)
        : types.Networks.TESTNET;
      sdk.StellarWalletsKit.init({
        modules,
        network,
        selectedWalletId: stored,
      });
      return { kit: sdk.StellarWalletsKit, modules };
    })();
  }
  return kitPromise;
}

export function formatWalletError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim().length > 0) return message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Wallet request failed.";
}

export function isUnsupportedSignMessageError(error: unknown): boolean {
  const message = formatWalletError(error).toLowerCase();
  return message.includes("does not support") && message.includes("signmessage");
}

export function toSignatureBase64(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }
  return "";
}

export async function listWalletOptions(): Promise<WalletOption[]> {
  const { kit } = await loadKit();
  const supported = await kit.refreshSupportedWallets();
  return supported.map((wallet) => {
    const meta = WALLET_META[wallet.id];
    return {
      id: wallet.id,
      name: meta?.name ?? wallet.name,
      description: meta?.description ?? "Compatible Stellar wallet.",
      url: wallet.url,
      icon: wallet.icon,
      isAvailable: wallet.isAvailable,
      kind: meta?.kind ?? "extension",
    };
  });
}

export async function connectWalletWithKit(walletId: string): Promise<WalletConnection> {
  if (!isSupportedWalletId(walletId)) {
    throw new Error("Unsupported wallet selection.");
  }
  const { kit } = await loadKit();
  kit.setWallet(walletId);
  const { address } = await kit.fetchAddress();
  if (!address) {
    throw new Error("Wallet did not return a public key.");
  }
  storeWalletId(walletId);

  let network: string | null = null;
  let networkPassphrase: string | null = null;
  try {
    const details = await kit.getNetwork();
    if (details?.network) network = details.network;
    if (details?.networkPassphrase) networkPassphrase = details.networkPassphrase;
  } catch {
    // Many wallets (LOBSTR, Albedo, Rabet, Hana, xBull) do not expose the
    // active network to dapps. Signing still passes the expected passphrase
    // to wallets that accept it.
  }

  return {
    address,
    walletId,
    walletName: walletDisplayName(walletId),
    network,
    networkPassphrase,
  };
}

export async function getWalletNetwork(
  walletId: string,
): Promise<{ network: string | null; networkPassphrase: string | null }> {
  try {
    const { kit } = await loadKit();
    kit.setWallet(walletId);
    const details = await kit.getNetwork();
    return {
      network: details?.network ?? null,
      networkPassphrase: details?.networkPassphrase ?? null,
    };
  } catch {
    return { network: null, networkPassphrase: null };
  }
}

export async function signWalletMessage(params: {
  walletId: string;
  message: string;
  address: string;
  networkPassphrase?: string;
}): Promise<string> {
  const { kit } = await loadKit();
  kit.setWallet(params.walletId);
  const result = (await kit.signMessage(params.message, {
    address: params.address,
    networkPassphrase: params.networkPassphrase ?? EXPECTED_NETWORK_PASSPHRASE,
  })) as unknown;
  const signed =
    typeof result === "string"
      ? result
      : result && typeof result === "object" && "signedMessage" in result
        ? (result as { signedMessage?: unknown }).signedMessage
        : null;
  return toSignatureBase64(signed);
}

export async function signWalletTransaction(params: {
  walletId: string;
  xdr: string;
  address: string;
  networkPassphrase?: string;
}): Promise<string> {
  const { kit } = await loadKit();
  kit.setWallet(params.walletId);
  const result = (await kit.signTransaction(params.xdr, {
    address: params.address,
    networkPassphrase: params.networkPassphrase ?? EXPECTED_NETWORK_PASSPHRASE,
  })) as unknown;
  const signed =
    typeof result === "string"
      ? result
      : result && typeof result === "object" && "signedTxXdr" in result
        ? (result as { signedTxXdr?: unknown }).signedTxXdr
        : null;
  if (typeof signed !== "string" || signed.length === 0) {
    throw new Error("Transaction signature was declined.");
  }
  return signed;
}

export async function disconnectWalletKit(): Promise<void> {
  if (typeof window === "undefined" || !kitPromise) return;
  try {
    const { kit } = await kitPromise;
    await kit.disconnect();
  } catch {
    // Some wallets have no disconnect endpoint; local state is still cleared.
  }
}
