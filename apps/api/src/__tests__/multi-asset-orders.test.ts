import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { buildApp } from "../application.js";
import { aggregateParentTotalsByAsset } from "../blockchain/aureon.js";
import { getConfig, resetConfigCache } from "../config/env.js";
import {
  parseCreatedParentId,
  resolveEffectiveParentAsset,
  resolveFundingToken,
  resolveSelectedAsset,
} from "../blockchain/assets.js";
import {
  normalizeChildOrder,
  normalizeParentOrder,
} from "../blockchain/serializers.js";
import type { ParentOrder } from "../blockchain/types.js";
import {
  getParentAssetMetadata,
  getParentAssetMetadataMany,
  resetParentAssetMemoryStore,
  saveParentAssetMetadata,
} from "../db/parentAssetStore.js";
import {
  getOpenTaskRecord,
  resetTaskMemoryStore,
} from "../db/taskStore.js";
import { resetLocalWorkflowStore } from "../db/workflowStore.js";
import { signSessionToken } from "../services/auth.js";
import { createAgreement } from "../services/agreements.js";
import { createOpenTask, type CreateOpenTaskInput } from "../services/tasks.js";
import {
  DEFAULT_USDC_CONTRACT_ID,
  DEFAULT_XLM_CONTRACT_ID,
} from "../utils/assets.js";
import { ValidationError } from "../utils/errors.js";

const previousDatabaseUrl = process.env.DATABASE_URL;
delete process.env.DATABASE_URL;
resetConfigCache();

const app = await buildApp({ logger: false });
const CONTRACT_ID = "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH";
const EXPLORER = "https://stellar.expert/explorer/testnet";

function parentFixture(overrides: Partial<ParentOrder> = {}): ParentOrder {
  const assetTokenAddress = overrides.asset_token_address ?? DEFAULT_USDC_CONTRACT_ID;
  const assetCode = overrides.asset_code ?? "USDC";
  const total = overrides.total_budget ?? "1000000000";
  return {
    id: 900_001,
    owner: "GCQLIV2IRXOYH63BFJ4PPPWH4HDNS446WXL7RVDQ5JBE6XYDEV33G5YQ",
    approver: "GCP6SNDU5CSGLP6AVLYGHXBEHLEM3RDT56LBPBB6LC2NHIPUQUEPOJXD",
    total_budget: total,
    funded_amount: "1000000000",
    allocated_budget: "0",
    settled_amount: "0",
    refunded_amount: "0",
    unallocated_budget: total,
    remaining_escrow: "1000000000",
    open_child_count: 0,
    status: "Active",
    token_address: assetTokenAddress,
    asset_code: assetCode,
    asset_token_address: assetTokenAddress,
    total_budget_usdc: "100.00",
    funded_amount_usdc: "100.00",
    allocated_budget_usdc: "0.00",
    settled_amount_usdc: "0.00",
    refunded_amount_usdc: "0.00",
    remaining_escrow_usdc: "100.00",
    unallocated_budget_usdc: "100.00",
    explorer_url: `${EXPLORER}/contract/${CONTRACT_ID}`,
    source: "stellar-soroban",
    ...overrides,
  };
}

function rawParent(tokenAddress: string | null) {
  return {
    isOk: () => true,
    isErr: () => false,
    unwrap: () => ({
      owner: "GCQLIV2IRXOYH63BFJ4PPPWH4HDNS446WXL7RVDQ5JBE6XYDEV33G5YQ",
      approver: "GCP6SNDU5CSGLP6AVLYGHXBEHLEM3RDT56LBPBB6LC2NHIPUQUEPOJXD",
      total_budget: 200_000_000n,
      funded_amount: 0n,
      allocated_budget: 0n,
      settled_amount: 0n,
      refunded_amount: 0n,
      open_child_count: 0,
      status: { tag: "Active" },
      token_address: tokenAddress,
    }),
  };
}

function rawChild() {
  return {
    isOk: () => true,
    isErr: () => false,
    unwrap: () => ({
      parent_id: 5n,
      provider: "GAC55QXQXWHMAYRVQJ3QNFMTTLZD2FFBEMKLULARWUNSFFS7UGLCUUJC",
      budget: 80_000_000n,
      status: { tag: "Submitted" },
      evidence_hash: null,
      submission_count: 1,
      rejection_reason: null,
      settled_amount: 0n,
      dispute_reason: null,
      dispute_resolution: null,
    }),
  };
}

before(() => {
  resetParentAssetMemoryStore();
  resetTaskMemoryStore();
  resetLocalWorkflowStore();
});

after(async () => {
  await app.close();
  resetParentAssetMemoryStore();
  resetTaskMemoryStore();
  resetLocalWorkflowStore();
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousDatabaseUrl;
  resetConfigCache();
});

describe("multi-asset backend configuration and selection", () => {
  it("configures verified Testnet USDC and native XLM SAC defaults", () => {
    const config = getConfig();
    assert.equal(config.STELLAR_USDC_CONTRACT_ID, DEFAULT_USDC_CONTRACT_ID);
    assert.equal(config.STELLAR_XLM_CONTRACT_ID, DEFAULT_XLM_CONTRACT_ID);
    assert.equal(
      config.STELLAR_XLM_CONTRACT_ID,
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
  });

  it("resolves selected asset and rejects mismatched or unknown token addresses", () => {
    assert.deepEqual(resolveSelectedAsset(), {
      assetCode: "USDC",
      assetTokenAddress: DEFAULT_USDC_CONTRACT_ID,
    });
    assert.deepEqual(resolveSelectedAsset({ assetCode: "XLM" }), {
      assetCode: "XLM",
      assetTokenAddress: DEFAULT_XLM_CONTRACT_ID,
    });
    assert.deepEqual(
      resolveSelectedAsset({ tokenAddress: DEFAULT_USDC_CONTRACT_ID }),
      { assetCode: "USDC", assetTokenAddress: DEFAULT_USDC_CONTRACT_ID },
    );
    assert.throws(
      () =>
        resolveSelectedAsset({
          assetCode: "XLM",
          tokenAddress: DEFAULT_USDC_CONTRACT_ID,
        }),
      /does not match/i,
    );
    assert.throws(
      () => resolveSelectedAsset({ assetCode: "EURC" }),
      /Unsupported asset/i,
    );
    assert.throws(
      () =>
        resolveSelectedAsset({
          tokenAddress: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        }),
      /Unsupported asset token/i,
    );
  });

  it("resolves funding tokens from the stored Parent Order asset only", () => {
    const xlmParent = {
      assetCode: "XLM" as const,
      assetTokenAddress: DEFAULT_XLM_CONTRACT_ID,
    };
    const usdcParent = {
      assetCode: "USDC" as const,
      assetTokenAddress: DEFAULT_USDC_CONTRACT_ID,
    };

    assert.equal(resolveFundingToken(xlmParent, {}), DEFAULT_XLM_CONTRACT_ID);
    assert.equal(
      resolveFundingToken(xlmParent, { tokenAddress: DEFAULT_XLM_CONTRACT_ID }),
      DEFAULT_XLM_CONTRACT_ID,
    );
    assert.equal(
      resolveFundingToken(usdcParent, { tokenAddress: DEFAULT_USDC_CONTRACT_ID }),
      DEFAULT_USDC_CONTRACT_ID,
    );
    assert.throws(
      () => resolveFundingToken(xlmParent, { tokenAddress: DEFAULT_USDC_CONTRACT_ID }),
      /does not match/i,
    );
    assert.throws(
      () => resolveFundingToken(xlmParent, { assetCode: "USDC" }),
      /does not match/i,
    );
    assert.throws(
      () => resolveFundingToken(usdcParent, { assetCode: "XLM" }),
      /does not match/i,
    );
  });
});

describe("multi-asset serializers and legacy compatibility", () => {
  it("normalizes XLM and USDC Parent Orders and defaults legacy records to USDC", () => {
    const xlm = normalizeParentOrder(
      7,
      rawParent(DEFAULT_XLM_CONTRACT_ID),
      EXPLORER,
      CONTRACT_ID,
    );
    assert.equal(xlm.asset_code, "XLM");
    assert.equal(xlm.asset_token_address, DEFAULT_XLM_CONTRACT_ID);

    const legacyUsdc = normalizeParentOrder(
      8,
      rawParent(DEFAULT_USDC_CONTRACT_ID),
      EXPLORER,
      CONTRACT_ID,
    );
    assert.equal(legacyUsdc.asset_code, "USDC");
    assert.equal(legacyUsdc.asset_token_address, DEFAULT_USDC_CONTRACT_ID);

    const legacyUnfunded = normalizeParentOrder(
      9,
      rawParent(null),
      EXPLORER,
      CONTRACT_ID,
    );
    assert.equal(legacyUnfunded.token_address, null);
    assert.equal(legacyUnfunded.asset_code, "USDC");
    assert.equal(legacyUnfunded.asset_token_address, DEFAULT_USDC_CONTRACT_ID);

    const selectedXlm = normalizeParentOrder(
      10,
      rawParent(null),
      EXPLORER,
      CONTRACT_ID,
      { assetCode: "XLM", assetTokenAddress: DEFAULT_XLM_CONTRACT_ID },
    );
    assert.equal(selectedXlm.asset_code, "XLM");
    assert.equal(selectedXlm.asset_token_address, DEFAULT_XLM_CONTRACT_ID);
  });

  it("normalizes Child Orders with inherited asset metadata and legacy defaults", () => {
    const xlmChild = normalizeChildOrder(
      11,
      rawChild(),
      EXPLORER,
      CONTRACT_ID,
      { assetCode: "XLM", assetTokenAddress: DEFAULT_XLM_CONTRACT_ID },
    );
    assert.equal(xlmChild.asset_code, "XLM");
    assert.equal(xlmChild.asset_token_address, DEFAULT_XLM_CONTRACT_ID);

    const legacyChild = normalizeChildOrder(
      12,
      rawChild(),
      EXPLORER,
      CONTRACT_ID,
    );
    assert.equal(legacyChild.asset_code, "USDC");
    assert.equal(legacyChild.asset_token_address, DEFAULT_USDC_CONTRACT_ID);
  });

  it("resolves unfunded metadata, prefers on-chain tokens, and keeps legacy USDC defaults", () => {
    assert.deepEqual(resolveEffectiveParentAsset(null, null), {
      assetCode: "USDC",
      assetTokenAddress: DEFAULT_USDC_CONTRACT_ID,
    });
    assert.deepEqual(
      resolveEffectiveParentAsset(null, {
        assetCode: "XLM",
        assetTokenAddress: DEFAULT_XLM_CONTRACT_ID,
      }),
      { assetCode: "XLM", assetTokenAddress: DEFAULT_XLM_CONTRACT_ID },
    );
    assert.deepEqual(
      resolveEffectiveParentAsset(DEFAULT_XLM_CONTRACT_ID, {
        assetCode: "USDC",
        assetTokenAddress: DEFAULT_USDC_CONTRACT_ID,
      }),
      { assetCode: "XLM", assetTokenAddress: DEFAULT_XLM_CONTRACT_ID },
    );
  });

  it("keeps per-asset overview totals separate and legacy top-level totals USDC-only", () => {
    const assets = aggregateParentTotalsByAsset([
      parentFixture({
        id: 1,
        asset_code: "USDC",
        asset_token_address: DEFAULT_USDC_CONTRACT_ID,
        total_budget: "200000000",
        funded_amount: "200000000",
        remaining_escrow: "150000000",
        settled_amount: "50000000",
        unallocated_budget: "200000000",
      }),
      parentFixture({
        id: 2,
        asset_code: "XLM",
        asset_token_address: DEFAULT_XLM_CONTRACT_ID,
        total_budget: "500000000",
        funded_amount: "500000000",
        remaining_escrow: "500000000",
        unallocated_budget: "500000000",
      }),
    ]);

    assert.equal(assets.USDC.totalBudgetStroops, "200000000");
    assert.equal(assets.USDC.totalBudget, "20.00");
    assert.equal(assets.USDC.totalSettled, "5.00");
    assert.equal(assets.XLM.totalBudgetStroops, "500000000");
    assert.equal(assets.XLM.totalBudget, "50.00");
    assert.equal(assets.XLM.totalFunded, "50.00");
  });
});

describe("Parent Order asset metadata persistence", () => {
  it("stores and retrieves USDC and XLM metadata with a memory fallback when DB is unset", async () => {
    resetParentAssetMemoryStore();
    await saveParentAssetMetadata({
      parentOnchainId: 3001,
      assetCode: "USDC",
      assetTokenAddress: DEFAULT_USDC_CONTRACT_ID,
    });
    await saveParentAssetMetadata({
      parentOnchainId: 3002,
      assetCode: "XLM",
      assetTokenAddress: DEFAULT_XLM_CONTRACT_ID,
    });

    assert.deepEqual(await getParentAssetMetadata(3001), {
      parentOnchainId: 3001,
      assetCode: "USDC",
      assetTokenAddress: DEFAULT_USDC_CONTRACT_ID,
    });
    assert.deepEqual(await getParentAssetMetadata(3002), {
      parentOnchainId: 3002,
      assetCode: "XLM",
      assetTokenAddress: DEFAULT_XLM_CONTRACT_ID,
    });
    assert.equal(await getParentAssetMetadata(3999), null);

    const many = await getParentAssetMetadataMany([3001, 3002, 3999]);
    assert.equal(many.size, 2);
    assert.equal(many.get(3002)?.assetCode, "XLM");
  });

  it("parses created Parent Order IDs from Soroban return values", () => {
    assert.equal(parseCreatedParentId("42"), 42);
    assert.equal(parseCreatedParentId(42n), 42);
    assert.equal(parseCreatedParentId(42), 42);
    assert.equal(parseCreatedParentId("0"), null);
    assert.equal(parseCreatedParentId("not-an-id"), null);
    assert.equal(parseCreatedParentId(undefined), null);
  });
});

describe("multi-asset task and agreement propagation", () => {
  it("creates XLM marketplace tasks using the parent's persisted asset", async () => {
    resetTaskMemoryStore();
    const founder = Keypair.random().publicKey();
    const xlmParent = parentFixture({
      id: 700_001,
      owner: founder,
      approver: founder,
      token_address: null,
      asset_code: "XLM",
      asset_token_address: DEFAULT_XLM_CONTRACT_ID,
      total_budget: "500000000",
      funded_amount: "500000000",
      unallocated_budget: "500000000",
      remaining_escrow: "500000000",
      total_budget_usdc: "50.00",
      funded_amount_usdc: "50.00",
      unallocated_budget_usdc: "50.00",
      remaining_escrow_usdc: "50.00",
    });
    const input: CreateOpenTaskInput = {
      parentOnchainId: xlmParent.id,
      title: "XLM funded verification",
      description: "Verify deliverables for an XLM-funded Parent Order with reproducible evidence.",
      deliverables: ["Evidence bundle"],
      acceptanceCriteria: [
        {
          criterionKey: "evidence",
          title: "Evidence complete",
          description: "All required evidence is present.",
          required: true,
        },
      ],
      budgetUsdc: "10",
      submissionDeadline: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    };
    const created = await createOpenTask(input, founder, async () => xlmParent);
    assert.equal(created.assetCode, "XLM");
    assert.equal(created.paymentAsset, DEFAULT_XLM_CONTRACT_ID);
    assert.equal(created.budgetUsdc, "10.00");
    assert.equal(created.budgetStroops, "100000000");

    const stored = await getOpenTaskRecord(created.id);
    assert.equal(stored?.assetCode, "XLM");
    assert.equal(stored?.paymentAsset, DEFAULT_XLM_CONTRACT_ID);

    const listRes = await app.inject({ method: "GET", url: "/api/tasks" });
    assert.equal(listRes.statusCode, 200);
    const listed = listRes.json().data.find((task: { id: string }) => task.id === created.id);
    assert.equal(listed.assetCode, "XLM");
    assert.equal(listed.paymentAsset, DEFAULT_XLM_CONTRACT_ID);
  });

  it("inherits XLM or default USDC payment assets when proposing agreements and rejects mismatches", async () => {
    resetParentAssetMemoryStore();
    resetLocalWorkflowStore();
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const approver = Keypair.random().publicKey();
    const deadline = new Date(Date.now() + 5 * 86_400_000).toISOString();
    const baseAgreement = {
      ownerAddress: owner,
      providerAddress: provider,
      approverAddress: approver,
      title: "Multi-asset agreement",
      description: "Agreement budget must use the Parent Order selected asset.",
      deliverables: ["Final report"],
      acceptanceCriteria: [
        {
          criterionKey: "criterion",
          title: "Criterion",
          description: "Deliverable satisfies criterion.",
          required: true,
        },
      ],
      budgetUsdc: "25",
      submissionDeadline: deadline,
    };

    await saveParentAssetMetadata({
      parentOnchainId: 880_001,
      assetCode: "XLM",
      assetTokenAddress: DEFAULT_XLM_CONTRACT_ID,
    });
    const xlmAgreement = await createAgreement(
      { ...baseAgreement, parentOnchainId: 880_001 },
      owner,
    );
    assert.equal(xlmAgreement.versions[0]?.paymentAsset, DEFAULT_XLM_CONTRACT_ID);

    await assert.rejects(
      () =>
        createAgreement(
          {
            ...baseAgreement,
            parentOnchainId: 880_001,
            paymentAsset: DEFAULT_USDC_CONTRACT_ID,
          },
          owner,
        ),
      (error: unknown) =>
        error instanceof ValidationError && /does not match/i.test(error.message),
    );

    const legacyAgreement = await createAgreement(
      { ...baseAgreement, parentOnchainId: 880_002 },
      owner,
    );
    assert.equal(
      legacyAgreement.versions[0]?.paymentAsset,
      DEFAULT_USDC_CONTRACT_ID,
    );
  });
});

describe("multi-asset API guards", () => {
  it("exposes XLM contract metadata alongside existing USDC metadata", async () => {
    const res = await app.inject({ method: "GET", url: "/api/contract" });
    assert.equal(res.statusCode, 200);
    const data = res.json().data;
    assert.equal(data.usdcContractId, DEFAULT_USDC_CONTRACT_ID);
    assert.equal(data.xlmContractId, DEFAULT_XLM_CONTRACT_ID);
    assert.equal(data.assets.XLM, DEFAULT_XLM_CONTRACT_ID);
    assert.equal(data.methods.length, 14);
  });

  it("rejects mismatched asset metadata and token addresses before RPC work", async () => {
    const owner = Keypair.random().publicKey();
    const { token } = signSessionToken(owner);

    const createParent = await app.inject({
      method: "POST",
      url: "/api/parents",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        owner,
        approver: owner,
        totalBudgetUsdc: "10",
        assetCode: "XLM",
        assetTokenAddress: DEFAULT_USDC_CONTRACT_ID,
      },
    });
    assert.equal(createParent.statusCode, 400);
    assert.equal(createParent.json().error.code, "VALIDATION_ERROR");

    const submit = await app.inject({
      method: "POST",
      url: "/api/transactions/submit",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        signedXdr: "x".repeat(40),
        operation: "create_parent",
        assetCode: "XLM",
        assetTokenAddress: DEFAULT_USDC_CONTRACT_ID,
      },
    });
    assert.equal(submit.statusCode, 400);
    assert.equal(submit.json().error.code, "VALIDATION_ERROR");

    const balance = await app.inject({
      method: "GET",
      url: `/api/balances/${owner}?assetCode=XLM&tokenAddress=${DEFAULT_USDC_CONTRACT_ID}`,
    });
    assert.equal(balance.statusCode, 400);
    assert.equal(balance.json().error.code, "VALIDATION_ERROR");
  });

  it("requires wallet authentication to prepare a Parent Order", async () => {
    const owner = Keypair.random().publicKey();
    const res = await app.inject({
      method: "POST",
      url: "/api/parents",
      payload: {
        owner,
        approver: owner,
        totalBudgetUsdc: "10",
        assetCode: "XLM",
      },
    });
    assert.equal(res.statusCode, 401);
  });
});
