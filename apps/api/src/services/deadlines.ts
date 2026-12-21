import crypto from "node:crypto";
import {
  appendAuditEvent,
  getAgreementRecordByChildId,
  listDeadlineEvents,
  listEnhancedDisputes,
  listFounderReviews,
  listReviewTimeouts,
  saveDeadlineEvent,
  saveEnhancedDispute,
  saveReputationFact,
  saveReviewTimeout,
} from "../db/workflowStore.js";
import { getConfig } from "../config/env.js";
import { getActiveVersion } from "./agreements.js";
import type { DeadlineEvent, ReviewTimeoutRecord } from "./agreementTypes.js";

const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours before dueAt
const SYSTEM_ENGINE_ADDRESS =
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/**
 * Schedules a submission review deadline when a provider submits work.
 * Idempotent per (childOnchainId, submissionVersion).
 */
export async function scheduleReviewDeadline(params: {
  childOnchainId: number;
  submissionVersion: number;
  submittedAt?: string | undefined;
}): Promise<DeadlineEvent> {
  const agreement = await getAgreementRecordByChildId(params.childOnchainId);
  const config = getConfig();
  const submittedMs = params.submittedAt
    ? new Date(params.submittedAt).getTime()
    : Date.now();
  const reviewHours = agreement
    ? getActiveVersion(agreement).reviewPeriodHours
    : config.DEFAULT_REVIEW_PERIOD_HOURS;

  const dueAt = new Date(submittedMs + reviewHours * 3600_000).toISOString();
  const idempotencyKey = `review:${params.childOnchainId}:v${params.submissionVersion}`;

  const event: DeadlineEvent = {
    id: crypto.randomUUID(),
    idempotencyKey,
    agreementId: agreement?.id ?? null,
    childOnchainId: params.childOnchainId,
    deadlineType: "review",
    dueAt,
    status: "scheduled",
    triggeredAt: null,
    notes: `Review window (${reviewHours}h) for Child #${params.childOnchainId} v${params.submissionVersion}`,
    createdAt: new Date(submittedMs).toISOString(),
  };

  await saveDeadlineEvent(event);

  // Mark any open submission deadline for this child order as met
  const existingEvents = await listDeadlineEvents(params.childOnchainId);
  for (const existing of existingEvents) {
    if (existing.deadlineType === "submission" && existing.status !== "met") {
      existing.status = "met";
      existing.triggeredAt = new Date(submittedMs).toISOString();
      await saveDeadlineEvent(existing);
    }
  }

  // Record factual deadline adherence for provider submission
  if (agreement) {
    const activeVer = getActiveVersion(agreement);
    const onTime = submittedMs <= new Date(activeVer.submissionDeadline).getTime();
    await saveReputationFact({
      id: crypto.randomUUID(),
      walletAddress: agreement.providerAddress,
      factType: onTime ? "deadline_met" : "deadline_missed",
      childOnchainId: params.childOnchainId,
      amountStroops: null,
      verifiedSource: "deadline_engine",
      referenceId: `submit:${params.childOnchainId}:v${params.submissionVersion}`,
      recordedAt: new Date().toISOString(),
    });
  }

  return event;
}

export async function scheduleDisputeDeadlines(params: {
  childOnchainId: number;
  disputeId: string;
}): Promise<DeadlineEvent[]> {
  const agreement = await getAgreementRecordByChildId(params.childOnchainId);
  const config = getConfig();
  const windowHours = agreement
    ? getActiveVersion(agreement).disputePolicy.disputeWindowHours
    : config.DEFAULT_DISPUTE_WINDOW_HOURS;

  const now = Date.now();
  const evidenceEvent: DeadlineEvent = {
    id: crypto.randomUUID(),
    idempotencyKey: `dispute_evidence:${params.disputeId}`,
    agreementId: agreement?.id ?? null,
    childOnchainId: params.childOnchainId,
    deadlineType: "dispute_evidence",
    dueAt: new Date(now + Math.min(72, windowHours) * 3600_000).toISOString(),
    status: "scheduled",
    triggeredAt: null,
    notes: `Additional evidence window for dispute ${params.disputeId}`,
    createdAt: new Date(now).toISOString(),
  };
  const resolutionEvent: DeadlineEvent = {
    id: crypto.randomUUID(),
    idempotencyKey: `dispute_resolution:${params.disputeId}`,
    agreementId: agreement?.id ?? null,
    childOnchainId: params.childOnchainId,
    deadlineType: "dispute_resolution",
    dueAt: new Date(now + windowHours * 3600_000).toISOString(),
    status: "scheduled",
    triggeredAt: null,
    notes: `Target resolver decision deadline for dispute ${params.disputeId}`,
    createdAt: new Date(now).toISOString(),
  };

  await saveDeadlineEvent(evidenceEvent);
  await saveDeadlineEvent(resolutionEvent);
  return [evidenceEvent, resolutionEvent];
}

/**
 * Idempotent server-authoritative UTC deadline sweep.
 * - Sends reminders within 24h of dueAt.
 * - Marks overdue review deadlines as missed and triggers timeout escalation (never silently auto-approves!).
 * - Marks overdue submission deadlines without automatically invalidating late submissions.
 */
export async function processDueDeadlines(
  nowIso = new Date().toISOString(),
  options?: { childOnchainId?: number },
): Promise<{
  checked: number;
  reminded: number;
  missed: number;
  timeoutsCreated: ReviewTimeoutRecord[];
}> {
  const nowMs = new Date(nowIso).getTime();
  const events = await listDeadlineEvents(options?.childOnchainId);
  let reminded = 0;
  let missed = 0;
  const timeoutsCreated: ReviewTimeoutRecord[] = [];

  for (const event of events) {
    if (["met", "missed", "cancelled"].includes(event.status)) continue;

    const dueMs = new Date(event.dueAt).getTime();
    const agreement = await getAgreementRecordByChildId(event.childOnchainId);

    // Check if review was already completed before triggering timeout
    if (event.deadlineType === "review") {
      const reviews = await listFounderReviews(event.childOnchainId);
      const versionMatch = event.idempotencyKey.match(/:v(\d+)$/);
      const subVersion = versionMatch ? Number(versionMatch[1]) : 1;
      const alreadyReviewed = reviews.some((r) => r.submissionVersion >= subVersion);
      if (alreadyReviewed) {
        event.status = "met";
        event.triggeredAt = nowIso;
        await saveDeadlineEvent(event);
        continue;
      }
    }

    if (nowMs >= dueMs) {
      event.status = "missed";
      event.triggeredAt = nowIso;
      await saveDeadlineEvent(event);
      missed++;

      if (event.deadlineType === "review") {
        const versionMatch = event.idempotencyKey.match(/:v(\d+)$/);
        const subVersion = versionMatch ? Number(versionMatch[1]) : 1;
        const approverAddress = agreement?.approverAddress ?? "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
        const timeoutPolicy = agreement
          ? getActiveVersion(agreement).disputePolicy.reviewTimeoutPolicy
          : "escalate_to_resolver";

        const timeoutRecord: ReviewTimeoutRecord = {
          id: crypto.randomUUID(),
          deadlineEventId: event.id,
          agreementId: agreement?.id ?? null,
          childOnchainId: event.childOnchainId,
          submissionVersion: subVersion,
          approverAddress,
          dueAt: event.dueAt,
          detectedAt: nowIso,
          resolutionAction:
            timeoutPolicy === "escalate_to_resolver"
              ? "escalated_for_independent_review"
              : "reminder_and_extension_logged",
          resolvedAt: null,
        };
        await saveReviewTimeout(timeoutRecord);
        timeoutsCreated.push(timeoutRecord);

        if (timeoutPolicy === "escalate_to_resolver") {
          const existing = await listEnhancedDisputes(event.childOnchainId);
          if (!existing.some((d) => d.status !== "resolved")) {
            await saveEnhancedDispute({
              id: crypto.randomUUID(),
              childOnchainId: event.childOnchainId,
              agreementId: agreement?.id ?? null,
              agreementVersion: agreement?.activeVersion ?? null,
              raisedBy: agreement?.providerAddress ?? SYSTEM_ENGINE_ADDRESS,
              reason: `Approver missed agreed review deadline (${event.dueAt}). Escalated to protect provider from indefinite payment withholding.`,
              triggerSource: "deadline_timeout",
              founderReviewId: null,
              aiReportId: null,
              evidenceRefs: [],
              status: "open",
              outcome: null,
              resolverAddress: null,
              resolutionReason: null,
              createdAt: nowIso,
              resolvedAt: null,
            });
          }
        }

        if (agreement) {
          await saveReputationFact({
            id: crypto.randomUUID(),
            walletAddress: agreement.approverAddress,
            factType: "review_timeout_missed",
            childOnchainId: event.childOnchainId,
            amountStroops: null,
            verifiedSource: "deadline_engine",
            referenceId: event.id,
            recordedAt: nowIso,
          });
        }
      }

      await appendAuditEvent({
        id: crypto.randomUUID(),
        entityType: "deadline_event",
        entityId: event.id,
        eventType: `deadline_missed:${event.deadlineType}`,
        actorAddress: null,
        payload: { childOnchainId: event.childOnchainId, dueAt: event.dueAt },
        createdAt: nowIso,
      });
    } else if (event.status === "scheduled" && dueMs - nowMs <= REMINDER_WINDOW_MS) {
      event.status = "reminded";
      event.triggeredAt = nowIso;
      await saveDeadlineEvent(event);
      reminded++;
    }
  }

  return {
    checked: events.length,
    reminded,
    missed,
    timeoutsCreated,
  };
}

export async function getDeadlineOverview(childOnchainId?: number) {
  const [events, timeouts] = await Promise.all([
    listDeadlineEvents(childOnchainId),
    listReviewTimeouts(),
  ]);
  const nowMs = Date.now();
  return {
    serverUtcNow: new Date(nowMs).toISOString(),
    events: events.map((e) => ({
      ...e,
      remainingSeconds: Math.max(
        0,
        Math.floor((new Date(e.dueAt).getTime() - nowMs) / 1000),
      ),
      isOverdue: nowMs > new Date(e.dueAt).getTime() && e.status !== "met",
    })),
    timeouts: childOnchainId
      ? timeouts.filter((t) => t.childOnchainId === childOnchainId)
      : timeouts,
  };
}
