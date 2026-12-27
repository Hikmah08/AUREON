import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ASSET_CODES,
  ASSET_CONTRACT_IDS,
  USDC_CONTRACT_ID,
  XLM_CONTRACT_ID,
  assetCodeForToken,
  formatAssetAmount,
  formatAssetFromStroops,
  getOverviewAssetTotals,
  isAssetCode,
  resolveAgreementAsset,
  resolveOrderAsset,
  tokenForAsset,
} from "../lib/api.ts";
import type { OverviewMetrics } from "../lib/types.ts";

const LEGACY_USDC_TOKEN = USDC_CONTRACT_ID;
const XLM_TOKEN = XLM_CONTRACT_ID;

function legacyOverview(overrides: Partial<OverviewMetrics> = {}): OverviewMetrics {
  return {
    contractId: "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH",
    network: "testnet",
    latestLedger: 123,
    parentCount: 1,
    activeParentCount: 1,
    closedParentCount: 0,
    childCount: 1,
    activeChildCount: 1,
    settledChildCount: 0,
    cancelledChildCount: 0,
    disputedChildCount: 0,
    rejectedChildCount: 0,
    totalBudgetStroops: "200000000",
    totalFundedStroops: "200000000",
    totalAllocatedStroops: "0",
    totalSettledStroops: "0",
    totalRefundedStroops: "0",
    totalEscrowRemainingStroops: "200000000",
    totalBudgetUsdc: "20.00",
    totalFundedUsdc: "20.00",
    totalAllocatedUsdc: "0.00",
    totalSettledUsdc: "0.00",
    totalRefundedUsdc: "0.00",
    totalEscrowRemainingUsdc: "20.00",
    assets: undefined as unknown as OverviewMetrics["assets"],
    disputesRequiringAttention: [],
    recentParents: [],
    recentChildren: [],
    syncedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Frontend multi-asset helpers", () => {
  it("configures both USDC and native XLM Testnet SAC contracts", () => {
    assert.deepEqual([...ASSET_CODES], ["USDC", "XLM"]);
    assert.equal(tokenForAsset("USDC"), USDC_CONTRACT_ID);
    assert.equal(tokenForAsset("XLM"), XLM_CONTRACT_ID);
    assert.equal(ASSET_CONTRACT_IDS.XLM, XLM_CONTRACT_ID);
    assert.equal(isAssetCode("USDC"), true);
    assert.equal(isAssetCode("XLM"), true);
    assert.equal(isAssetCode("EURC"), false);
    assert.equal(assetCodeForToken(XLM_TOKEN), "XLM");
    assert.equal(assetCodeForToken(LEGACY_USDC_TOKEN), "USDC");
  });

  it("formats every asset amount with its own ticker", () => {
    assert.equal(formatAssetFromStroops("200000000", "USDC"), "20.00 USDC");
    assert.equal(formatAssetFromStroops("200000000", "XLM"), "20.00 XLM");
    assert.equal(formatAssetAmount("25.5", "XLM"), "25.5 XLM");
    assert.equal(formatAssetAmount(undefined, "USDC"), "0.00 USDC");
  });

  it("resolves Parent Order and Child Order assets with legacy USDC fallback", () => {
    assert.deepEqual(
      resolveOrderAsset({
        asset_code: "XLM",
        asset_token_address: XLM_TOKEN,
        token_address: null,
      }),
      { code: "XLM", token: XLM_TOKEN },
    );
    assert.deepEqual(
      resolveOrderAsset({
        asset_code: "USDC",
        asset_token_address: USDC_CONTRACT_ID,
        token_address: USDC_CONTRACT_ID,
      }),
      { code: "USDC", token: USDC_CONTRACT_ID },
    );
    assert.deepEqual(
      resolveOrderAsset({
        asset_code: undefined as unknown as "USDC",
        asset_token_address: undefined as unknown as string,
        token_address: LEGACY_USDC_TOKEN,
      }),
      { code: "USDC", token: USDC_CONTRACT_ID },
    );
    assert.deepEqual(
      resolveOrderAsset({
        asset_code: undefined as unknown as "USDC",
        asset_token_address: undefined as unknown as string,
        token_address: null,
      }),
      { code: "USDC", token: USDC_CONTRACT_ID },
    );
    assert.deepEqual(
      resolveOrderAsset({
        asset_code: "XLM",
        asset_token_address: undefined as unknown as string,
        token_address: null,
      }),
      { code: "XLM", token: XLM_TOKEN },
    );
  });

  it("resolves agreement payment assets without assuming USDC", () => {
    assert.equal(resolveAgreementAsset(XLM_TOKEN), "XLM");
    assert.equal(resolveAgreementAsset(USDC_CONTRACT_ID), "USDC");
    assert.equal(resolveAgreementAsset(undefined), "USDC");
  });

  it("keeps overview totals separate per asset and supports legacy API responses", () => {
    const legacy = getOverviewAssetTotals(legacyOverview());
    assert.equal(legacy.USDC.totalBudgetStroops, "200000000");
    assert.equal(legacy.USDC.totalBudget, "20.00");
    assert.equal(legacy.XLM.totalBudgetStroops, "0");
    assert.equal(legacy.XLM.totalBudget, "0.00");

    const mixed = getOverviewAssetTotals(
      legacyOverview({
        assets: {
          USDC: {
            assetCode: "USDC",
            totalBudgetStroops: "100000000",
            totalFundedStroops: "100000000",
            totalAllocatedStroops: "0",
            totalSettledStroops: "25000000",
            totalRefundedStroops: "0",
            totalEscrowRemainingStroops: "75000000",
            totalBudget: "10.00",
            totalFunded: "10.00",
            totalAllocated: "0.00",
            totalSettled: "2.50",
            totalRefunded: "0.00",
            totalEscrowRemaining: "7.50",
          },
          XLM: {
            assetCode: "XLM",
            totalBudgetStroops: "500000000",
            totalFundedStroops: "500000000",
            totalAllocatedStroops: "0",
            totalSettledStroops: "100000000",
            totalRefundedStroops: "50000000",
            totalEscrowRemainingStroops: "350000000",
            totalBudget: "50.00",
            totalFunded: "50.00",
            totalAllocated: "0.00",
            totalSettled: "10.00",
            totalRefunded: "5.00",
            totalEscrowRemaining: "35.00",
          },
        },
      }),
    );
    assert.equal(mixed.USDC.totalSettledStroops, "25000000");
    assert.equal(mixed.XLM.totalSettledStroops, "100000000");
    assert.equal(mixed.USDC.totalFunded, "10.00");
    assert.equal(mixed.XLM.totalFunded, "50.00");
  });
});
