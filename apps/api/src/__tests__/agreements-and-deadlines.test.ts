import { describe, it, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { closePool } from "../db/pool.js";
import {
  activateAgreementWithFunding,
  confirmAgreementVersion,
  createAgreement,
  getAgreement,
  proposeAgreementAmendment,
} from "../services/agreements.js";
import {
  processDueDeadlines,
  scheduleReviewDeadline,
} from "../services/deadlines.js";
import {
  listEnhancedDisputes,
  listReputationFacts,
  resetLocalWorkflowStore,
} from "../db/workflowStore.js";
import { ConflictError, ForbiddenError } from "../utils/errors.js";
import { cleanupTestFixtures, nextTestChildId } from "./testHelpers.js";

const futureIso = (hoursFromNow: number) =>
  new Date(Date.now() + hoursFromNow * 3600_000).toISOString();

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
  await closePool();
});

describe("Agreement Engine & Mutual Confirmation", () => {
  it("creates proposal, allows provider modification request, mutual confirmation, and activates only when funded", async () => {
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const approver = Keypair.random().publicKey();
    const childId = nextTestChildId();
    createdChildIds.push(childId);
    createdWallets.push(owner, provider, approver);

    const created = await createAgreement(
      {
        parentOnchainId: 10,
        childOnchainId: childId,
        ownerAddress: owner,
        providerAddress: provider,
        approverAddress: approver,
        title: "Build Soroban Indexing Service",
        description: "Implement reliable event indexing with tests and documentation.",
        deliverables: ["TypeScript indexer", "Integration tests"],
        acceptanceCriteria: [
          {
            criterionKey: "tests_pass",
            title: "All tests pass",
            description: "Unit and integration test suites pass cleanly.",
            required: true,
          },
        ],
        budgetUsdc: "15",
        submissionDeadline: futureIso(72),
        verificationCategory: "software_development",
      },
      owner,
    );
    createdAgreementIds.push(created.id);

    assert.equal(created.status, "proposed");
    assert.equal(created.currentVersion, 1);
    assert.equal(created.versions.length, 1);
    const v1Hash = created.currentAgreementHash;

    // Cannot activate before provider confirmation
    await assert.rejects(
      () =>
        activateAgreementWithFunding({
          agreementId: created.id,
          fundedVerified: true,
          actorAddress: owner,
        }),
      (e: unknown) => e instanceof ConflictError,
    );

    // Provider requests modification -> creates v2, preserves v1
    const amended = await proposeAgreementAmendment({
      agreementId: created.id,
      actorAddress: provider,
      changeSummary: "Extend deadline by 24 hours for security testing",
      patch: { submissionDeadline: futureIso(96) },
    });

    assert.equal(amended.currentVersion, 2);
    assert.equal(amended.versions.length, 2);
    assert.equal(amended.versions[0]!.agreementHash, v1Hash);
    assert.notEqual(amended.currentAgreementHash, v1Hash);
    assert.equal(amended.status, "modification_requested");

    // Owner confirms v2 -> becomes confirmed (not yet active because unfunded)
    const confirmed = await confirmAgreementVersion({
      agreementId: created.id,
      actorAddress: owner,
      comment: "Approved deadline extension.",
    });
    assert.equal(confirmed.status, "confirmed");
    assert.equal(confirmed.activeVersion, 2);

    // Unfunded activation must fail
    await assert.rejects(
      () =>
        activateAgreementWithFunding({
          agreementId: created.id,
          fundedVerified: false,
          actorAddress: owner,
        }),
      (e: unknown) => e instanceof ConflictError,
    );

    // Funded activation succeeds
    const active = await activateAgreementWithFunding({
      agreementId: created.id,
      childOnchainId: childId,
      fundedVerified: true,
      actorAddress: owner,
    });
    assert.equal(active.status, "active");
    assert.equal(active.fundedVerified, true);

    // Post-activation unilateral amendment keeps activeVersion=2 until OTHER party confirms v3
    const v3 = await proposeAgreementAmendment({
      agreementId: created.id,
      actorAddress: owner,
      changeSummary: "Attempt to tighten deadline unilaterally",
      patch: { submissionDeadline: futureIso(12) },
    });
    assert.equal(v3.status, "amendment_proposed");
    assert.equal(v3.activeVersion, 2); // v2 remains active!
    assert.equal(v3.currentVersion, 3);
  });

  it("blocks unauthorized third parties from creating or confirming agreements", async () => {
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const stranger = Keypair.random().publicKey();
    createdWallets.push(owner, provider, stranger);

    await assert.rejects(
      () =>
        createAgreement(
          {
            parentOnchainId: 10,
            ownerAddress: owner,
            providerAddress: provider,
            approverAddress: owner,
            title: "Unauthorized",
            description: "Should be blocked by ownership check.",
            deliverables: ["doc"],
            acceptanceCriteria: [
              { criterionKey: "c1", title: "C1", description: "Desc", required: true },
            ],
            budgetUsdc: "5",
            submissionDeadline: futureIso(48),
          },
          stranger,
        ),
      (e: unknown) => e instanceof ForbiddenError,
    );

    const agreement = await createAgreement(
      {
        parentOnchainId: 10,
        ownerAddress: owner,
        providerAddress: provider,
        approverAddress: owner,
        title: "Valid Agreement",
        description: "Created by rightful owner.",
        deliverables: ["doc"],
        acceptanceCriteria: [
          { criterionKey: "c1", title: "C1", description: "Desc", required: true },
        ],
        budgetUsdc: "5",
        submissionDeadline: futureIso(48),
      },
      owner,
    );
    createdAgreementIds.push(agreement.id);

    await assert.rejects(
      () =>
        confirmAgreementVersion({
          agreementId: agreement.id,
          actorAddress: stranger,
        }),
      (e: unknown) => e instanceof ForbiddenError,
    );
    const reloaded = await getAgreement(agreement.id);
    assert.equal(reloaded.confirmations.length, 1);
  });
});

describe("Deadline & Timeout Engine (Worker Protection)", () => {
  it("records on-time vs late submission facts and escalates missed review deadlines", async () => {
    const owner = Keypair.random().publicKey();
    const provider = Keypair.random().publicKey();
    const approver = Keypair.random().publicKey();
    const childId = nextTestChildId();
    const submittedAtDate = new Date(Date.now() - 60 * 60_000);
    const dueAtDate = new Date(submittedAtDate.getTime() + 24 * 60 * 60_000);
    createdChildIds.push(childId);
    createdWallets.push(owner, provider, approver);

    const ag = await createAgreement(
      {
        parentOnchainId: 1,
        childOnchainId: childId,
        ownerAddress: owner,
        providerAddress: provider,
        approverAddress: approver,
        title: "Market Report",
        description: "Detailed market analysis with verified primary sources.",
        deliverables: ["PDF report"],
        acceptanceCriteria: [
          { criterionKey: "sources", title: "Sources cited", description: "At least 5 primary sources", required: true },
        ],
        budgetUsdc: "10",
        submissionDeadline: futureIso(24),
        reviewPeriodHours: 24,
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

    // Provider submits BEFORE deadline
    const submittedAt = submittedAtDate.toISOString();
    const reviewEvent = await scheduleReviewDeadline({
      childOnchainId: childId,
      submissionVersion: 1,
      submittedAt,
    });
    assert.equal(reviewEvent.dueAt, dueAtDate.toISOString());

    // 10 hours before dueAt -> triggers reminder (scoped to this child order)
    const remindAt = new Date(dueAtDate.getTime() - 10 * 60 * 60_000);
    const remindRes = await processDueDeadlines(remindAt.toISOString(), {
      childOnchainId: childId,
    });
    assert.equal(remindRes.reminded, 1);
    assert.equal(remindRes.missed, 0);

    // After dueAt with no founder response -> creates timeout + dispute escalation (does NOT auto-approve silently)
    const missAt = new Date(dueAtDate.getTime() + 60 * 60_000);
    const missRes = await processDueDeadlines(missAt.toISOString(), {
      childOnchainId: childId,
    });
    assert.equal(missRes.missed, 1);
    assert.equal(missRes.timeoutsCreated.length, 1);

    const disputes = await listEnhancedDisputes(childId);
    assert.equal(disputes.length, 1);
    assert.equal(disputes[0]!.triggerSource, "deadline_timeout");

    // Idempotent second sweep creates zero duplicates
    const secondSweep = await processDueDeadlines(
      new Date(dueAtDate.getTime() + 2 * 60 * 60_000).toISOString(),
      {
      childOnchainId: childId,
      },
    );
    assert.equal(secondSweep.timeoutsCreated.length, 0);

    const providerFacts = await listReputationFacts(provider);
    assert.ok(providerFacts.some((f) => f.factType === "deadline_met"));

    const approverFacts = await listReputationFacts(approver);
    assert.ok(approverFacts.some((f) => f.factType === "review_timeout_missed"));
  });
});
