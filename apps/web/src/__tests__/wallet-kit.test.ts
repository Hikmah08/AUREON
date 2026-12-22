import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WALLET_ID,
  formatWalletError,
  isSupportedWalletId,
  isUnsupportedSignMessageError,
  toSignatureBase64,
  walletDisplayName,
} from "../lib/walletKit.ts";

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
});
