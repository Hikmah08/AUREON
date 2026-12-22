import { describe, it, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { buildApp } from "../application.js";
import { resetConfigCache } from "../config/env.js";
import { closePool } from "../db/pool.js";
import {
  resetLocalWorkflowStore,
  listVerificationReports,
} from "../db/workflowStore.js";
import {
  buildStrategyUserPrompt,
  runDeterministicChecks,
  type VerificationStrategyInput,
} from "../services/verificationStrategies.js";
import {
  assertCurrentSubmissionVersion,
  assertSettlementEligibility,
  submitFounderReview,
  triggerAiVerification,
} from "../services/verification.js";
import {
  activateAgreementWithFunding,
  confirmAgreementVersion,
  createAgreement,
} from "../services/agreements.js";
import { formatStroopsToUsdc, parseAmountToStroops } from "../utils/money.js";
import { ConflictError } from "../utils/errors.js";
import { cleanupTestFixtures, nextTestChildId } from "./testHelpers.js";
import { signSessionToken } from "../services/auth.js";
import { assertEvidenceSubmitter } from "../routes/evidence.js";

const app = await buildApp({ logger: false });

let createdAgreementIds: string[] = [];
let createdChildIds: number[] = [];
let createdWallets: string[] = [];

beforeEach(() => {
  resetLocalWorkflowStore();
  createdAgreementIds = [];
  createdChildIds = [];
  createdWallets = [];
});

afterEach(async () => {
  await cleanupTestFixtures({
    agreementIds: createdAgreementIds,
    childIds: createdChildIds,
    walletAddresses: createdWallets,
  });
});

after(async () => {
  delete process.env.EVIDENCE_REQUIRE_AUTH;
  resetConfigCache();
  await app.close();
  await closePool();
});

describe("Phase 3D/3E — Security & AI Verification Reliability", () => {
  it("blocks unauthenticated calls to AI verification trigger (quota protection)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/verifications/child/3/run-ai",
      payload: {},
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error.code, "UNAUTHORIZED");
  });

  it("restricts global transaction reconciliation to configured operator wallets", async () => {
    const wallet = Keypair.random().publicKey();
    const { token } = signSessionToken(wallet);
    const res = await app.inject({
      method: "POST",
      url: "/api/transactions/reconcile",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "FORBIDDEN");
  });

  it("allows evidence submission only for the authenticated assigned provider", () => {
    const provider = Keypair.random().publicKey();
    const otherWallet = Keypair.random().publicKey();
    assert.doesNotThrow(() =>
      assertEvidenceSubmitter(provider, provider, provider),
    );
    assert.throws(
      () => assertEvidenceSubmitter(provider, otherWallet, otherWallet),
      { code: "FORBIDDEN" },
    );
    assert.throws(
      () => assertEvidenceSubmitter(provider, provider, otherWallet),
      { code: "FORBIDDEN" },
    );
  });

  it("blocks unauthenticated evidence reads when EVIDENCE_REQUIRE_AUTH=true", async () => {
    process.env.EVIDENCE_REQUIRE_AUTH = "true";
    resetConfigCache();
    for (const [method, url] of [
      ["GET", "/api/evidence"],
      ["GET", "/api/evidence/child/3"],
      ["GET", "/api/evidence/11111111-1111-4111-8111-111111111111"],
      ["GET", "/api/evidence/11111111-1111-4111-8111-111111111111/download"],
      ["POST", "/api/evidence/11111111-1111-4111-8111-111111111111/verify"],
    ] as const) {
      const res = await app.inject({ method, url });
      assert.equal(res.statusCode, 401, `${method} ${url}`);
    }
    delete process.env.EVIDENCE_REQUIRE_AUTH;
    resetConfigCache();
  });

  it("ensures AI prompt structurally excludes founder verdict and secrets", () => {
    const input: VerificationStrategyInput & Record<string, unknown> = {
      category: "research_analysis",
      title: "Research Task",
      description: "Verify primary sources.",
      deliverables: ["report.pdf"],
      acceptanceCriteria: [
        {
          criterionKey: "sources",
          title: "Primary sources",
          description: "At least 5 primary citations.",
          required: true,
        },
      ],
      submissionDeadline: "2026-12-30T00:00:00.000Z",
      submittedAt: "2026-12-29T00:00:00.000Z",
      submissionVersion: 1,
      evidenceHash: "f".repeat(64),
      evidences: [],
      // Attempt to sneak a founder verdict into the object
      founderVerdict: "APPROVED",
      privateKey: "SSECRET",
    };

    const checks = runDeterministicChecks(input);
    const prompt = buildStrategyUserPrompt(input, checks);

    assert.ok(!prompt.includes("APPROVED"));
    assert.ok(!prompt.includes("founderVerdict"));
    assert.ok(!prompt.includes("SSECRET"));
    assert.ok(prompt.includes("Primary sources"));
    assert.ok(checks.requiresHumanReview.some((r) => r.includes("primary sources")));
  });

  it("handles missing AI keys honestly with INCONCLUSIVE and preserves audit trail", async () => {
    const childId = nextTestChildId();
    createdChildIds.push(childId);

    const res = await triggerAiVerification({
      childOnchainId: childId,
      submissionVersion: 1,
      evidenceHash: "1".repeat(64),
      evidences: [],
      adapter: null,
    });
    assert.equal(res.report?.verdict, "INCONCLUSIVE");
    assert.equal(res.report?.confidence, 0);
    const saved = await listVerificationReports(childId);
    assert.equal(saved.length, 1);
    assert.equal(saved[0]!.evaluatedEvidenceHash, "1".repeat(64));
  });

  it("rejects wildcard CORS and HTTP AI/S3 endpoints in production config", async () => {
    const { loadConfig } = await import("../config/env.js");
    assert.throws(() =>
      loadConfig({
        NODE_ENV: "production",
        AUTH_TOKEN_SECRET: "x".repeat(40),
        CORS_ORIGINS: "https://app.aureon.example",
      }),
    );
    assert.throws(() =>
      loadConfig({
        NODE_ENV: "production",
        AUTH_TOKEN_SECRET: "x".repeat(40),
        CORS_ORIGINS: "*",
      }),
    );
    assert.throws(() =>
      loadConfig({
        NODE_ENV: "production",
        AUTH_TOKEN_SECRET: "x".repeat(40),
        CORS_ORIGINS: "https://app.aureon.example",
        S3_ENDPOINT: "http://insecure.example.com",
        EVIDENCE_STORAGE_BACKEND: "s3",
        S3_BUCKET: "b",
        S3_ACCESS_KEY_ID: "k",
        S3_SECRET_ACCESS_KEY: "s",
      }),
    );
    assert.throws(() =>
      loadConfig({
        NODE_ENV: "production",
        AUTH_TOKEN_SECRET: "x".repeat(40),
        CORS_ORIGINS: "https://app.aureon.example",
        AI_VERIFICATION_PROVIDER: "custom",
        AI_VERIFICATION_BASE_URL: "http://insecure-ai.example.com",
      }),
    );
    assert.throws(
      () =>
        loadConfig({
          NODE_ENV: "production",
          AUTH_TOKEN_SECRET: "x".repeat(40),
          CORS_ORIGINS: "https://app.aureon.example",
          DATABASE_URL: "postgres://localhost/aureon",
          REDIS_URL: "redis://localhost",
          EVIDENCE_REQUIRE_AUTH: "false",
        }),
      /EVIDENCE_REQUIRE_AUTH=true is required in production/,
    );
  });
});

describe("Phase 3F — Settlement & Financial Invariants", () => {
  it("avoids floating-point errors on Stellar stroops arithmetic", () => {
    // 0.1 + 0.2 = 0.30000000000000004 in IEEE-754 float, exact in bigint stroops
    const a = parseAmountToStroops("0.1");
    const b = parseAmountToStroops("0.2");
    assert.equal(a + b, 3_000_000n);
    assert.equal(formatStroopsToUsdc(a + b), "0.30");

    // Max precision (7 decimals)
    const smallest = parseAmountToStroops("0.0000001");
    assert.equal(smallest, 1n);
    assert.equal(formatStroopsToUsdc(smallest), "0.0000001");

    // Rejects invalid >7 decimal or non-positive amounts
    assert.throws(() => parseAmountToStroops("0.00000001"));
    assert.throws(() => parseAmountToStroops("0.00"));
    assert.throws(() => parseAmountToStroops("-10"));
  });

  it("blocks settlement on INCONCLUSIVE AI verdict and matching rejections without confiscating funds", async () => {
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const approver = Keypair.random().publicKey();
    const childId = nextTestChildId();
    createdChildIds.push(childId);
    createdWallets.push(owner, provider, approver);

    const ag = await createAgreement(
      {
        parentOnchainId: 8,
        childOnchainId: childId,
        ownerAddress: owner,
        providerAddress: provider,
        approverAddress: approver,
        title: "Design Task",
        description: "Deliver dashboard mockups in Figma/PNG.",
        deliverables: ["home.png"],
        acceptanceCriteria: [
          { criterionKey: "layout", title: "Responsive layout", description: "Desktop + mobile", required: true },
        ],
        budgetUsdc: "7.5",
        submissionDeadline: new Date(Date.now() + 86400_000).toISOString(),
        verificationCategory: "design",
      },
      owner,
    );
    createdAgreementIds.push(ag.id);

    await confirmAgreementVersion({ agreementId: ag.id, actorAddress: provider });
    await activateAgreementWithFunding({
      agreementId: ag.id,
      childOnchainId: childId,
      fundedVerified: true,
      actorAddress: owner,
    });

    await submitFounderReview({
      childOnchainId: childId,
      submissionVersion: 1,
      approverAddress: approver,
      expectedApproverAddress: approver,
      verdict: "APPROVED",
      reason: "Visual design meets brand expectations.",
    });

    const inc = await triggerAiVerification({
      childOnchainId: childId,
      submissionVersion: 1,
      evidenceHash: "2".repeat(64),
      evidences: [],
      adapter: null,
    });
    assert.equal(inc.decision.overallStatus, "HUMAN_REVIEW_REQUIRED");
    assert.equal(inc.decision.settlementStatus, "LOCKED");

    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: childId,
          onchainStatus: "Accepted",
          parentFundedAmount: "75000000",
        }),
      ConflictError,
    );

    // Matching rejections keep settlement LOCKED (do not confiscate/refund automatically)
    await submitFounderReview({
      childOnchainId: childId,
      submissionVersion: 2,
      approverAddress: approver,
      expectedApproverAddress: approver,
      verdict: "REJECTED",
      reason: "Missing mobile viewport frames.",
    });
    const bothRej = await triggerAiVerification({
      childOnchainId: childId,
      submissionVersion: 2,
      evidenceHash: "3".repeat(64),
      evidences: [],
      adapter: {
        providerName: "test",
        modelName: "test",
        async evaluate() {
          return {
            verdict: "REJECTED",
            confidence: 0.9,
            criteriaResults: [
              { criterionKey: "layout", title: "Responsive layout", status: "NOT_MET", evidence: "Missing mobile", notes: "" },
            ],
            supportingEvidence: [],
            identifiedShortcomings: ["Mobile frames missing"],
            explanation: "Both required viewports not present.",
          };
        },
      },
    });
    assert.equal(bothRej.decision.overallStatus, "REJECTED_REVISION_OR_DISPUTE");
    assert.equal(bothRej.decision.settlementStatus, "LOCKED");
  });

  it("binds verification and settlement eligibility to the current on-chain submission version", async () => {
    assert.throws(
      () => assertCurrentSubmissionVersion({ childOnchainId: 1, submissionCount: 0 }),
      ConflictError,
    );
    assert.throws(
      () =>
        assertCurrentSubmissionVersion({
          childOnchainId: 1,
          submissionCount: 1,
          requestedVersion: 2,
        }),
      ConflictError,
    );
    assert.equal(
      assertCurrentSubmissionVersion({
        childOnchainId: 1,
        submissionCount: 2,
        requestedVersion: 2,
      }),
      2,
    );

    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const approver = Keypair.random().publicKey();
    const childId = nextTestChildId();
    createdChildIds.push(childId);
    createdWallets.push(owner, provider, approver);

    const ag = await createAgreement(
      {
        parentOnchainId: 8,
        childOnchainId: childId,
        ownerAddress: owner,
        providerAddress: provider,
        approverAddress: approver,
        title: "Version Binding Task",
        description: "Ensure verification cannot be recorded against a fabricated version.",
        deliverables: ["report.pdf"],
        acceptanceCriteria: [
          { criterionKey: "layout", title: "Layout", description: "Complete layout", required: true },
        ],
        budgetUsdc: "5",
        submissionDeadline: new Date(Date.now() + 86400_000).toISOString(),
      },
      owner,
    );
    createdAgreementIds.push(ag.id);

    await confirmAgreementVersion({ agreementId: ag.id, actorAddress: provider });
    await activateAgreementWithFunding({
      agreementId: ag.id,
      childOnchainId: childId,
      fundedVerified: true,
      actorAddress: owner,
    });

    await submitFounderReview({
      childOnchainId: childId,
      submissionVersion: 2,
      approverAddress: approver,
      expectedApproverAddress: approver,
      verdict: "APPROVED",
      reason: "Approved against criteria.",
    });
    const ai = await triggerAiVerification({
      childOnchainId: childId,
      submissionVersion: 2,
      evidenceHash: "4".repeat(64),
      evidences: [],
      adapter: {
        providerName: "test",
        modelName: "test",
        async evaluate() {
          return {
            verdict: "APPROVED",
            confidence: 0.9,
            criteriaResults: [
              { criterionKey: "layout", title: "Layout", status: "MET", evidence: "Complete", notes: "" },
            ],
            supportingEvidence: [],
            identifiedShortcomings: [],
            explanation: "Meets criteria.",
          };
        },
      },
    });
    assert.equal(ai.decision.overallStatus, "ELIGIBLE_FOR_SETTLEMENT");

    // Current on-chain submission is still v1 — v2 approval must NOT unlock settlement.
    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: childId,
          onchainStatus: "Accepted",
          parentFundedAmount: "50000000",
          submissionCount: 1,
          childProvider: provider,
          parentOwner: owner,
          parentApprover: approver,
        }),
      ConflictError,
    );

    // Matching current submission version and on-chain participants unlocks settlement.
    await assertSettlementEligibility({
      childOnchainId: childId,
      onchainStatus: "Accepted",
      parentFundedAmount: "50000000",
      submissionCount: 2,
      childProvider: provider,
      parentOwner: owner,
      parentApprover: approver,
    });

    // Agreement not bound to the on-chain provider blocks settlement.
    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: childId,
          onchainStatus: "Accepted",
          parentFundedAmount: "50000000",
          submissionCount: 2,
          childProvider: owner,
          parentOwner: owner,
          parentApprover: approver,
        }),
      ConflictError,
    );
  });

  it("blocks settlement when agreement is confirmed but NOT yet funded/active", async () => {
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const childId = nextTestChildId();
    createdChildIds.push(childId);
    createdWallets.push(owner, provider);

    const ag = await createAgreement(
      {
        parentOnchainId: 9,
        childOnchainId: childId,
        ownerAddress: owner,
        providerAddress: provider,
        approverAddress: owner,
        title: "Unfunded Order",
        description: "Agreement confirmed without escrow funding.",
        deliverables: ["doc"],
        acceptanceCriteria: [
          { criterionKey: "c1", title: "Doc", description: "Delivered", required: true },
        ],
        budgetUsdc: "5",
        submissionDeadline: new Date(Date.now() + 86400_000).toISOString(),
      },
      owner,
    );
    createdAgreementIds.push(ag.id);

    await confirmAgreementVersion({ agreementId: ag.id, actorAddress: provider });
    assert.equal(ag.fundedVerified, false);

    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: childId,
          onchainStatus: "Accepted",
          parentFundedAmount: "50000000",
        }),
      ConflictError,
    );
  });
});
