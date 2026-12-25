import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WALLET_ID,
  connectVarialWallet,
  detectVarialAvailability,
  formatWalletError,
  isSupportedWalletId,
  isUnsupportedSignMessageError,
  toSignatureBase64,
  walletDisplayName,
} from "../lib/walletKit.ts";

const VALID_STELLAR_ADDRESS = `G${"A".repeat(55)}`;

function createVarialSdk(overrides: {
  isConnected?: () => Promise<{ isConnected: boolean; error?: unknown }>;
  requestAccess?: () => Promise<{ address: string; error?: unknown }>;
  getNetwork?: () => Promise<{ network: string; networkPassphrase: string; error?: unknown }>;
} = {}) {
  const calls: string[] = [];
  const sdk = {
    isConnected: async () => {
      calls.push("isConnected");
      return { isConnected: true };
    },
    requestAccess: async () => {
      calls.push("requestAccess");
      return { address: VALID_STELLAR_ADDRESS };
    },
    getNetwork: async () => {
      calls.push("getNetwork");
      return {
        network: "TESTNET",
        networkPassphrase: "Test SDF Network ; September 2015",
      };
    },
    getAddress: async () => {
      calls.push("getAddress");
      return { address: VALID_STELLAR_ADDRESS };
    },
    ...overrides,
  };
  return { calls, sdk };
}

describe("Multi-wallet kit helpers", () => {
  it("supports the required Stellar wallets with display names", () => {
    for (const id of ["varial", "lobstr", "xbull", "albedo", "rabet", "hana"]) {
      assert.equal(isSupportedWalletId(id), true, id);
      assert.ok(walletDisplayName(id).length > 0);
    }
    assert.equal(walletDisplayName("varial"), "Freighter / Varial");
    assert.equal(DEFAULT_WALLET_ID, "varial");
    assert.equal(isSupportedWalletId("unknown-wallet"), false);
  });

  it("normalizes kit error objects and Error instances", () => {
    assert.equal(
      formatWalletError({ code: -3, message: 'Albedo does not support the "signMessage" function' }),
      'Albedo does not support the "signMessage" function',
    );
    assert.equal(formatWalletError(new Error("User declined")), "User declined");
    assert.equal(formatWalletError("plain failure"), "plain failure");
    assert.equal(formatWalletError(null), "Wallet request failed.");
  });

  it("detects wallets that cannot sign messages so auth can fall back to a transaction", () => {
    assert.equal(
      isUnsupportedSignMessageError({
        code: -3,
        message: 'Albedo does not support the "signMessage" function',
      }),
      true,
    );
    assert.equal(
      isUnsupportedSignMessageError({
        code: -3,
        message: 'Rabet does not support the "signMessage" function',
      }),
      true,
    );
    assert.equal(
      isUnsupportedSignMessageError({ code: 1, message: "User declined signature request" }),
      false,
    );
    assert.equal(isUnsupportedSignMessageError(new Error("Network error")), false);
  });

  it("encodes wallet signature payloads to base64", () => {
    assert.equal(toSignatureBase64("MOCK_SIGNATURE_BASE64"), "MOCK_SIGNATURE_BASE64");
    const bytes = new Uint8Array([1, 2, 3, 4]);
    assert.equal(toSignatureBase64(bytes), Buffer.from(bytes).toString("base64"));
    assert.equal(
      toSignatureBase64(bytes.buffer),
      Buffer.from(bytes).toString("base64"),
    );
    assert.equal(toSignatureBase64(null), "");
  });

  it("connects Varial by explicitly requesting access and never calling getAddress", async () => {
    const { calls, sdk } = createVarialSdk();
    const connection = await connectVarialWallet(sdk);

    assert.deepEqual(calls, ["isConnected", "requestAccess", "getNetwork"]);
    assert.equal(connection.address, VALID_STELLAR_ADDRESS);
    assert.equal(connection.walletId, "varial");
    assert.equal(connection.walletName, "Freighter / Varial");
    assert.equal(connection.network, "TESTNET");
    assert.equal(connection.networkPassphrase, "Test SDF Network ; September 2015");
  });

  it("rejects gracefully when the Varial extension is not installed", async () => {
    const calls: string[] = [];
    const sdk = createVarialSdk({
      isConnected: async () => {
        calls.push("isConnected");
        return { isConnected: false };
      },
      requestAccess: async () => {
        calls.push("requestAccess");
        return { address: VALID_STELLAR_ADDRESS };
      },
    }).sdk;

    await assert.rejects(() => connectVarialWallet(sdk), /Varial was not detected/i);
    assert.deepEqual(calls, ["isConnected"]);
  });

  it("reports a rejected Varial permission request without calling getAddress", async () => {
    let requestAccessCalls = 0;
    const varial = createVarialSdk({
      requestAccess: async () => {
        requestAccessCalls += 1;
        return {
          address: "",
          error: { code: 1, message: "User rejected the access request" },
        };
      },
    });

    await assert.rejects(
      () => connectVarialWallet(varial.sdk),
      /access request was rejected/i,
    );
    assert.equal(requestAccessCalls, 1);
    assert.ok(!varial.calls.includes("getAddress"));
    assert.ok(!varial.calls.includes("getNetwork"));
  });

  it("handles a locked Varial wallet that returns an empty address without an error", async () => {
    const sdk = createVarialSdk({
      requestAccess: async () => ({ address: "" }),
    });

    await assert.rejects(
      () => connectVarialWallet(sdk.sdk),
      /did not grant access.*Unlock/i,
    );
    assert.ok(!sdk.calls.includes("getAddress"));
  });

  it("handles Varial locked-wallet errors with a clear message", async () => {
    const sdk = createVarialSdk({
      requestAccess: async () => ({
        address: "",
        error: { code: 1, message: "Wallet is locked" },
      }),
    });

    await assert.rejects(() => connectVarialWallet(sdk.sdk), /Varial is locked/i);
    assert.ok(!sdk.calls.includes("getAddress"));
  });

  it("handles a stale Varial extension bridge without attempting a connection", async () => {
    const calls: string[] = [];
    const sdk = createVarialSdk({
      isConnected: async () => {
        calls.push("isConnected");
        return {
          isConnected: false,
          error: { message: "Unable to send message to extension" },
        };
      },
      requestAccess: async () => {
        calls.push("requestAccess");
        return { address: VALID_STELLAR_ADDRESS };
      },
    }).sdk;

    await assert.rejects(
      () => connectVarialWallet(sdk),
      /extension connection is unavailable.*Reload/i,
    );
    assert.deepEqual(calls, ["isConnected"]);
  });
});

describe("Varial availability detection", () => {
  function createDetectionSdk(options: {
    result?: { isConnected: boolean; error?: unknown } | Error;
  }) {
    const calls: string[] = [];
    return {
      calls,
      sdk: {
        isConnected: async () => {
          calls.push("isConnected");
          if (options.result instanceof Error) throw options.result;
          return options.result ?? { isConnected: false };
        },
        requestAccess: async () => {
          calls.push("requestAccess");
          return { address: VALID_STELLAR_ADDRESS };
        },
      },
    };
  }

  it("reports installed and unlocked Varial as available without requesting permission", async () => {
    const { calls, sdk } = createDetectionSdk({ result: { isConnected: true } });
    assert.equal(await detectVarialAvailability(sdk), true);
    assert.deepEqual(calls, ["isConnected"]);
  });

  it("keeps Varial available when the extension is installed but locked", async () => {
    const { calls, sdk } = createDetectionSdk({
      result: {
        isConnected: false,
        error: { code: -1, message: "The wallet is locked. Unlock Varial and try again." },
      },
    });
    assert.equal(await detectVarialAvailability(sdk), true);
    assert.deepEqual(calls, ["isConnected"]);
  });

  it("keeps Varial available when a previous connection permission was rejected", async () => {
    const { calls, sdk } = createDetectionSdk({
      result: {
        isConnected: false,
        error: { code: -4, message: "The user rejected this request." },
      },
    });
    assert.equal(await detectVarialAvailability(sdk), true);
    assert.deepEqual(calls, ["isConnected"]);
  });

  it("reports Varial as not detected when the extension is unavailable", async () => {
    const { calls, sdk } = createDetectionSdk({ result: { isConnected: false } });
    assert.equal(await detectVarialAvailability(sdk), false);
    assert.deepEqual(calls, ["isConnected"]);
  });

  it("reports Varial as not detected when the extension bridge cannot be reached", async () => {
    const { sdk } = createDetectionSdk({
      result: {
        isConnected: false,
        error: { code: -1, message: "Unable to send message to extension" },
      },
    });
    assert.equal(await detectVarialAvailability(sdk), false);
  });

  it("handles thrown detection errors for locked and unavailable states", async () => {
    const locked = createDetectionSdk({ result: new Error("Wallet is locked") });
    assert.equal(await detectVarialAvailability(locked.sdk), true);

    const missing = createDetectionSdk({
      result: new Error("Receiving end does not exist"),
    });
    assert.equal(await detectVarialAvailability(missing.sdk), false);
  });
});
