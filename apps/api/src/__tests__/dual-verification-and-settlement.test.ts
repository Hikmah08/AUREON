import { describe, it, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { closePool } from "../db/pool.js";
import {
  assertSettlementEligibility,
  evaluateVerificationMatrix,
  submitFounderReview,
  triggerAiVerification,
} from "../services/verification.js";
import {
  activateAgreementWithFunding,
  confirmAgreementVersion,
  createAgreement,
} from "../services/agreements.js";
import { type AiProviderAdapter } from "../services/aiVerification.js";
import {
  buildS3ObjectUrl,
  buildSigV4Headers,
} from "../services/evidenceStorage.js";
import {
  listEnhancedDisputes,
  resetLocalWorkflowStore,
} from "../db/workflowStore.js";
import { ConflictError, ForbiddenError, ValidationError } from "../utils/errors.js";
import { cleanupTestFixtures, nextTestChildId } from "./testHelpers.js";

const mockAdapter = (payload: unknown): AiProviderAdapter => ({
  providerName: "test-adapter",
  modelName: "test-model-v1",
  async evaluate() {
    return payload;
  },
});

const validReport = (verdict: "APPROVED" | "REJECTED" | "INCONCLUSIVE") => ({
  verdict,
  confidence: verdict === "INCONCLUSIVE" ? 0.3 : 0.92,
  criteriaResults: [
    {
      criterionKey: "c1",
      title: "Deliverable present",
      status: verdict === "APPROVED" ? "MET" : verdict === "REJECTED" ? "NOT_MET" : "INCONCLUSIVE",
      evidence: "Evaluated submitted payload",
      notes: "Test note",
    },
  ],
  supportingEvidence: ["artifact.json"],
  identifiedShortcomings: verdict === "REJECTED" ? ["Missing required section"] : [],
  explanation: `Test evaluation concluded ${verdict}.`,
});

let createdAgreementIds: string[] = [];
let createdChildIds: number[] = [];
let createdWallets: string[] = [];

async function createActiveAgreement(
  childId: number,
  owner: string,
  provider: string,
  approver: string,
  verificationConfig?: { requireDualApproval: boolean },
) {
  const ag = await createAgreement(
    {
      parentOnchainId: 5,
      childOnchainId: childId,
      ownerAddress: owner,
      providerAddress: provider,
      approverAddress: approver,
      title: "Test Work Order",
      description: "Complete deliverable with all required acceptance criteria.",
      deliverables: ["artifact.json"],
      acceptanceCriteria: [
        { criterionKey: "c1", title: "Deliverable present", description: "Must be complete", required: true },
      ],
      budgetUsdc: "12",
      submissionDeadline: new Date(Date.now() + 86400_000).toISOString(),
      verificationCategory: "research_analysis",
      ...(verificationConfig ? { verificationConfig } : {}),
    },
    owner,
  );
  createdAgreementIds.push(ag.id);
  await confirmAgreementVersion({ agreementId: ag.id, actorAddress: provider });
  return activateAgreementWithFunding({
    agreementId: ag.id,
    childOnchainId: childId,
    fundedVerified: true,
    actorAddress: owner,
  });
}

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
  await closePool();
});

describe("Verification Decision Matrix (Part 4)", () => {
  it("evaluates every combination accurately", () => {
    assert.equal(evaluateVerificationMatrix("APPROVED", "APPROVED").overallStatus, "ELIGIBLE_FOR_SETTLEMENT");
    assert.equal(evaluateVerificationMatrix("REJECTED", "REJECTED").overallStatus, "REJECTED_REVISION_OR_DISPUTE");
    assert.equal(evaluateVerificationMatrix("APPROVED", "REJECTED").overallStatus, "DISPUTE_ESCALATION");
    assert.equal(evaluateVerificationMatrix("REJECTED", "APPROVED").overallStatus, "DISPUTE_ESCALATION");
    assert.equal(evaluateVerificationMatrix("APPROVED", "INCONCLUSIVE").overallStatus, "HUMAN_REVIEW_REQUIRED");
    assert.equal(evaluateVerificationMatrix("REJECTED", "INCONCLUSIVE").overallStatus, "HUMAN_REVIEW_REQUIRED");
    assert.equal(evaluateVerificationMatrix("PENDING", "APPROVED").overallStatus, "AWAITING_VERIFICATION");
    assert.equal(evaluateVerificationMatrix("APPROVED", "PENDING").overallStatus, "AWAITING_VERIFICATION");
  });
});

describe("Dual Verification Engine & Settlement Gate", () => {
  it("blocks settlement without an agreement or when dual approval is disabled", async () => {
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const approver = Keypair.random().publicKey();
    const childWithoutAgreement = nextTestChildId();
    createdChildIds.push(childWithoutAgreement);
    createdWallets.push(owner, provider, approver);

    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: childWithoutAgreement,
          onchainStatus: "Accepted",
          parentFundedAmount: "120000000",
        }),
      (e: unknown) => e instanceof ConflictError,
    );

    const childWithoutDualGate = nextTestChildId();
    createdChildIds.push(childWithoutDualGate);
    await createActiveAgreement(
      childWithoutDualGate,
      owner,
      provider,
      approver,
      { requireDualApproval: false },
    );
    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: childWithoutDualGate,
          onchainStatus: "Accepted",
          parentFundedAmount: "120000000",
        }),
      (e: unknown) => e instanceof ConflictError,
    );
  });

  it("allows settlement only when both founder and AI approve", async () => {
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const approver = Keypair.random().publicKey();
    const childId = nextTestChildId();
    createdChildIds.push(childId);
    createdWallets.push(owner, provider, approver);
    await createActiveAgreement(childId, owner, provider, approver);

    // Founder approves alone -> settlement still blocked!
    await submitFounderReview({
      childOnchainId: childId,
      submissionVersion: 1,
      approverAddress: approver,
      expectedApproverAddress: approver,
      verdict: "APPROVED",
      reason: "Meets all requirements.",
    });

    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: childId,
          onchainStatus: "Accepted",
          parentFundedAmount: "120000000",
        }),
      (e: unknown) => e instanceof ConflictError,
    );

    // AI also approves -> settlement allowed
    const aiRes = await triggerAiVerification({
      childOnchainId: childId,
      submissionVersion: 1,
      evidenceHash: "a".repeat(64),
      evidences: [
        { id: "e1", originalFilename: "report.json", mimeType: "application/json", fileSizeBytes: 512, sha256Hash: "a".repeat(64) },
      ],
      adapter: mockAdapter(validReport("APPROVED")),
    });

    assert.equal(aiRes.decision.overallStatus, "ELIGIBLE_FOR_SETTLEMENT");
    assert.equal(aiRes.report?.submissionVersion, 1);

    await assertSettlementEligibility({
      childOnchainId: childId,
      onchainStatus: "Accepted",
      parentFundedAmount: "120000000",
    });

    // Duplicate verification request deduplicates cleanly
    const dup = await triggerAiVerification({
      childOnchainId: childId,
      submissionVersion: 1,
      evidenceHash: "a".repeat(64),
      evidences: [],
      adapter: mockAdapter(validReport("REJECTED")),
    });
    assert.equal(dup.deduplicated, true);
    assert.equal(dup.report?.verdict, "APPROVED");
  });

  it("escalates conflicting verdicts to dispute and blocks automatic settlement", async () => {
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const approver = Keypair.random().publicKey();
    const childId = nextTestChildId();
    createdChildIds.push(childId);
    createdWallets.push(owner, provider, approver);
    await createActiveAgreement(childId, owner, provider, approver);

    await submitFounderReview({
      childOnchainId: childId,
      submissionVersion: 1,
      approverAddress: approver,
      expectedApproverAddress: approver,
      verdict: "REJECTED",
      reason: "Primary sources were missing from appendix.",
    });

    const aiRes = await triggerAiVerification({
      childOnchainId: childId,
      submissionVersion: 1,
      evidenceHash: "b".repeat(64),
      evidences: [],
      adapter: mockAdapter(validReport("APPROVED")),
    });

    assert.equal(aiRes.decision.overallStatus, "DISPUTE_ESCALATION");
    assert.equal(aiRes.decision.disputeStatus, "OPEN");

    const disputes = await listEnhancedDisputes(childId);
    assert.equal(disputes.length, 1);
    assert.equal(disputes[0]!.triggerSource, "verdict_conflict");

    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: childId,
          onchainStatus: "Accepted",
          parentFundedAmount: "120000000",
        }),
      (e: unknown) => e instanceof ConflictError,
    );
  });

  it("handles unconfigured AI provider honestly (INCONCLUSIVE), malformed AI output, and provider errors", async () => {
    const childA = nextTestChildId();
    const childB = nextTestChildId();
    const childC = nextTestChildId();
    createdChildIds.push(childA, childB, childC);

    const noProvider = await triggerAiVerification({
      childOnchainId: childA,
      submissionVersion: 1,
      evidenceHash: "c".repeat(64),
      evidences: [],
      adapter: null,
    });
    assert.equal(noProvider.report?.verdict, "INCONCLUSIVE");
    assert.equal(noProvider.job.status, "completed");

    const malformed = await triggerAiVerification({
      childOnchainId: childB,
      submissionVersion: 1,
      evidenceHash: "d".repeat(64),
      evidences: [],
      adapter: mockAdapter({ verdict: "MAYBE", invalid: true }),
    });
    assert.equal(malformed.job.status, "failed");
    assert.equal(malformed.report?.verdict, "INCONCLUSIVE");
    assert.equal(malformed.report?.confidence, 0);
    assert.ok(malformed.job.lastError?.includes("Malformed AI verification verdict"));

    const throwing = await triggerAiVerification({
      childOnchainId: childC,
      submissionVersion: 1,
      evidenceHash: "e".repeat(64),
      evidences: [],
      adapter: {
        providerName: "broken",
        modelName: "none",
        async evaluate() {
          throw new Error("Simulated timeout");
        },
      },
    });
    assert.equal(throwing.job.status, "failed");
    assert.equal(throwing.job.lastError, "Simulated timeout");
    assert.equal(throwing.report?.verdict, "INCONCLUSIVE");
    assert.equal(throwing.decision.settlementStatus, "LOCKED");
  });

  it("enforces founder review authorization, mandatory rejection reason, and append-only immutability", async () => {
    const approver = Keypair.random().publicKey();
    const attacker = Keypair.random().publicKey();
    const childId = nextTestChildId();
    createdChildIds.push(childId);
    createdWallets.push(approver, attacker);

    await assert.rejects(
      () =>
        submitFounderReview({
          childOnchainId: childId,
          submissionVersion: 1,
          approverAddress: attacker,
          expectedApproverAddress: approver,
          verdict: "APPROVED",
          reason: "Unauthorized attempt.",
        }),
      (e: unknown) => e instanceof ForbiddenError,
    );

    await assert.rejects(
      () =>
        submitFounderReview({
          childOnchainId: childId,
          submissionVersion: 1,
          approverAddress: approver,
          expectedApproverAddress: approver,
          verdict: "REJECTED",
          reason: "No",
        }),
      (e: unknown) => e instanceof ValidationError,
    );

    const first = await submitFounderReview({
      childOnchainId: childId,
      submissionVersion: 1,
      approverAddress: approver,
      expectedApproverAddress: approver,
      verdict: "REJECTED",
      reason: "Missing unit test coverage on error paths.",
    });

    // Silent overwrite blocked
    await assert.rejects(
      () =>
        submitFounderReview({
          childOnchainId: childId,
          submissionVersion: 1,
          approverAddress: approver,
          expectedApproverAddress: approver,
          verdict: "APPROVED",
          reason: "Trying to silently change previous verdict.",
        }),
      (e: unknown) => e instanceof ConflictError,
    );

    // Explicit reassessment chains to previous review ID
    const reassessment = await submitFounderReview({
      childOnchainId: childId,
      submissionVersion: 1,
      approverAddress: approver,
      expectedApproverAddress: approver,
      verdict: "APPROVED",
      reason: "Reassessed after clarifying test execution logs.",
      isReassessment: true,
    });
    assert.equal(reassessment.review.isReassessment, true);
    assert.equal(reassessment.review.supersedesReviewId, first.review.id);
  });

  it("blocks settlement when already settled, unfunded, or disputed on-chain", async () => {
    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: nextTestChildId(),
          onchainStatus: "Settled",
          parentFundedAmount: "100",
        }),
      ConflictError,
    );
    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: nextTestChildId(),
          onchainStatus: "Accepted",
          parentFundedAmount: "0",
        }),
      ConflictError,
    );
    await assert.rejects(
      () =>
        assertSettlementEligibility({
          childOnchainId: nextTestChildId(),
          onchainStatus: "Disputed",
          parentFundedAmount: "100",
        }),
      ConflictError,
    );
  });

  it("generates valid AWS SigV4 headers for S3/R2 evidence storage", () => {
    const headers = buildSigV4Headers({
      method: "PUT",
      url: new URL("https://example.r2.cloudflarestorage.com/aureon-evidence/1234.pdf"),
      region: "auto",
      accessKeyId: "AKIAEXAMPLEKEY",
      secretAccessKey: "secret-example-value",
      payloadHash: "a".repeat(64),
      contentType: "application/pdf",
      now: new Date("2026-12-20T00:00:00.000Z"),
    });

    assert.ok(headers.Authorization?.startsWith("AWS4-HMAC-SHA256 Credential=AKIAEXAMPLEKEY/20261220/auto/s3/aws4_request"));
    assert.equal(headers["x-amz-date"], "20261220T000000Z");
    assert.equal(headers["x-amz-content-sha256"], "a".repeat(64));
  });

  it("builds S3 object URLs with endpoint path prefixes (Supabase Storage-compatible)", () => {
    const supabaseEndpoint = new URL(
      "https://abcdefghijklmno.supabase.co/storage/v1/s3",
    );
    const key = "12345678-1234-4234-8234-1234567890ab.pdf";

    const pathStyle = buildS3ObjectUrl(
      supabaseEndpoint,
      "aureon-evidence",
      key,
      true,
    );
    assert.equal(
      pathStyle.toString(),
      `https://abcdefghijklmno.supabase.co/storage/v1/s3/aureon-evidence/${key}`,
    );

    const virtualHost = buildS3ObjectUrl(
      supabaseEndpoint,
      "aureon-evidence",
      key,
      false,
    );
    assert.equal(
      virtualHost.toString(),
      `https://aureon-evidence.abcdefghijklmno.supabase.co/storage/v1/s3/${key}`,
    );

    assert.throws(() =>
      buildS3ObjectUrl(
        supabaseEndpoint,
        "aureon-evidence",
        "../../etc/passwd",
        true,
      ),
    );
  });
});
