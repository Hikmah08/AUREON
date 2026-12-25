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
    description: "Varial browser extension (formerly Freighter).",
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
  const varialSdk = await import("@stellar/varial-sdk").catch(() => null);
  const [supported, varialAvailable] = await Promise.all([
    kit.refreshSupportedWallets(),
    varialSdk ? detectVarialAvailability(varialSdk) : Promise.resolve(false),
  ]);
  return supported.map((wallet) => {
    const meta = WALLET_META[wallet.id];
    return {
      id: wallet.id,
      name: meta?.name ?? wallet.name,
      description: meta?.description ?? "Compatible Stellar wallet.",
      url: wallet.url,
      icon: wallet.icon,
      // The kit races every module's isAvailable() against a 1000 ms timer.
      // Varial's SDK isConnected() can legitimately take up to its own 2000 ms
      // messaging timeout (for example on a cold extension service worker), so
      // use the SDK's installation check directly and fall back to the kit
      // result if either check detects the extension.
      isAvailable:
        wallet.id === "varial" ? varialAvailable || wallet.isAvailable : wallet.isAvailable,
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

  // Varial (formerly Freighter) exposes an explicit permission flow:
  // isConnected() -> requestAccess() -> public key. requestAccess() can return
  // a valid address directly, while getAddress() only reads an already-granted
  // permission and returns an empty string otherwise. Connect through the SDK
  // so we never call getAddress() before authorization or discard the address
  // returned by an approved requestAccess().
  if (walletId === "varial") {
    const varialSdk = await import("@stellar/varial-sdk");
    return connectVarialWallet(varialSdk);
  }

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

export interface VarialProvider {
  isConnected(): Promise<{ isConnected: boolean; error?: unknown }>;
  requestAccess(): Promise<{ address: string; error?: unknown }>;
  getNetwork(): Promise<{
    network: string;
    networkPassphrase: string;
    error?: unknown;
  }>;
}

const STELLAR_PUBLIC_KEY_PATTERN = /^G[A-Z2-7]{55}$/;

export interface VarialDetectionProvider {
  isConnected(): Promise<{ isConnected: boolean; error?: unknown }>;
}

const VARIAL_UNAVAILABLE_PATTERN =
  /not installed|not detected|unavailable|no response|unable to send message|receiving end does not exist|context invalidated|node environment/i;

/**
 * Checks whether the Varial extension is installed without requesting access.
 * A locked wallet or a previously rejected permission still proves the
 * extension is present, so those errors must not be reported as "Not detected".
 */
export async function detectVarialAvailability(
  sdk: VarialDetectionProvider,
): Promise<boolean> {
  try {
    const result = await sdk.isConnected();
    if (result.isConnected) return true;
    if (result.error) {
      const message = formatWalletError(result.error);
      if (VARIAL_UNAVAILABLE_PATTERN.test(message)) return false;
      if (/lock|unlock|password|reject|denied|declin|cancel|permission|unauthori[sz]ed/i.test(message)) {
        return true;
      }
    }
    return false;
  } catch (error) {
    const message = formatWalletError(error);
    return !VARIAL_UNAVAILABLE_PATTERN.test(message) &&
      /lock|unlock|password|reject|denied|permission|unauthori[sz]ed/i.test(message);
  }
}

function describeVarialError(error: unknown, stage: "connect" | "access"): string {
  const message = formatWalletError(error);
  if (/lock|unlock|password/i.test(message)) {
    return "Varial is locked. Unlock the Varial extension and approve the connection request, then try again.";
  }
  if (/reject|denied|declin|cancel|closed|dismiss|refus|not approve|not allowed|unauthori[sz]ed|permission/i.test(message)) {
    return "Varial access request was rejected. Approve the connection request in Varial to connect AUREON.";
  }
  if (/unable to send message|receiving end does not exist|context invalidated/i.test(message)) {
    return "Varial is installed but the extension connection is unavailable. Reload this page (or reload Varial) and try again.";
  }
  return stage === "access"
    ? `Varial access request failed: ${message}`
    : `Unable to connect to Varial: ${message}`;
}

export async function connectVarialWallet(sdk: VarialProvider): Promise<WalletConnection> {
  let connected;
  try {
    connected = await sdk.isConnected();
  } catch (error) {
    throw new Error(describeVarialError(error, "connect"));
  }
  if (connected.error) {
    throw new Error(describeVarialError(connected.error, "connect"));
  }
  if (!connected.isConnected) {
    throw new Error(
      "Varial was not detected in this browser. Install the Varial extension, unlock it, then reload the page.",
    );
  }

  let access;
  try {
    access = await sdk.requestAccess();
  } catch (error) {
    throw new Error(describeVarialError(error, "access"));
  }
  if (access.error) {
    throw new Error(describeVarialError(access.error, "access"));
  }
  const address = typeof access.address === "string" ? access.address.trim() : "";
  if (!address) {
    throw new Error(
      "Varial did not grant access. Unlock the Varial extension and approve the connection request, then try again.",
    );
  }
  if (!STELLAR_PUBLIC_KEY_PATTERN.test(address)) {
    throw new Error("Varial returned an invalid public address.");
  }

  let network: string | null = null;
  let networkPassphrase: string | null = null;
  try {
    const details = await sdk.getNetwork();
    if (!details.error) {
      if (details.network) network = details.network;
      if (details.networkPassphrase) networkPassphrase = details.networkPassphrase;
    }
  } catch {
    // Network metadata is optional; signing still uses the expected passphrase.
  }

  storeWalletId("varial");
  return {
    address,
    walletId: "varial",
    walletName: walletDisplayName("varial"),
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
