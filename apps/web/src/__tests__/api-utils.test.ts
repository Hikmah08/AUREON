import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatBytes,
  formatUsdcFromStroops,
  shortAddress,
} from "../lib/api.ts";

describe("Frontend formatting helpers", () => {
  it("shortens Stellar addresses accurately", () => {
    const addr = "GCQLIV2IRXOYH63BFJ4PPPWH4HDNS446WXL7RVDQ5JBE6XYDEV33G5YQ";
    assert.equal(shortAddress(addr), "GCQLIV…3G5YQ");
    assert.equal(shortAddress(null), "—");
    assert.equal(shortAddress("short"), "short");
  });

  it("formats byte sizes cleanly", () => {
    assert.equal(formatBytes(512), "512 B");
    assert.equal(formatBytes(2048), "2.0 KB");
    assert.equal(formatBytes(2 * 1024 * 1024), "2.00 MB");
  });

  it("formats stroops to USDC display strings", () => {
    assert.equal(formatUsdcFromStroops("200000000"), "20.00");
    assert.equal(formatUsdcFromStroops("140000000"), "14.00");
    assert.equal(formatUsdcFromStroops("0"), "0.00");
  });
});
