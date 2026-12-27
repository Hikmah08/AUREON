import fs from "node:fs/promises";
import path from "node:path";
import type { PoolClient } from "pg";
import { dbQuery, isDatabaseConfigured } from "./pool.js";
import { ServiceUnavailableError } from "../utils/errors.js";
import type {
  AgreementConfirmation,
  AgreementRecord,
  AgreementVersion,
  AiVerificationReport,
  AuditEvent,
  DeadlineEvent,
  EnhancedDisputeRecord,
  FounderReviewRecord,
  ReputationFact,
  ReviewTimeoutRecord,
  RevisionRecord,
  VerificationDecisionRecord,
  VerificationJob,
} from "../services/agreementTypes.js";

export interface LocalStoreSnapshot {
  agreements: AgreementRecord[];
  verificationJobs: VerificationJob[];
  verificationReports: AiVerificationReport[];
  founderReviews: FounderReviewRecord[];
  decisions: VerificationDecisionRecord[];
  deadlineEvents: DeadlineEvent[];
  reviewTimeouts: ReviewTimeoutRecord[];
  revisions: RevisionRecord[];
  disputes: EnhancedDisputeRecord[];
  reputationFacts: ReputationFact[];
  auditEvents: AuditEvent[];
}

function emptySnapshot(): LocalStoreSnapshot {
  return {
    agreements: [],
    verificationJobs: [],
    verificationReports: [],
    founderReviews: [],
    decisions: [],
    deadlineEvents: [],
    reviewTimeouts: [],
    revisions: [],
    disputes: [],
    reputationFacts: [],
    auditEvents: [],
  };
}

let memoryStore: LocalStoreSnapshot = emptySnapshot();
let customStoreFile: string | null = null;

export function setLocalStoreFilePath(filePath: string | null) {
  customStoreFile = filePath;
}

export function resetLocalWorkflowStore() {
  memoryStore = emptySnapshot();
}

function getStoreFilePath(): string {
  return customStoreFile ?? path.resolve("./storage/workflow_state.json");
}

async function persistLocalSnapshot() {
  if (process.env.NODE_ENV === "test" && !customStoreFile) return;
  const file = getStoreFilePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(memoryStore, null, 2), "utf8");
}

export async function loadLocalSnapshotIfNeeded() {
  if (process.env.NODE_ENV === "test" && !customStoreFile) return;
  try {
    const raw = await fs.readFile(getStoreFilePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalStoreSnapshot>;
    memoryStore = { ...emptySnapshot(), ...parsed };
  } catch {
    // File does not exist yet
  }
}

/**
 * Returns true when PostgreSQL is configured AND reachable.
 * Once reachable, repository queries propagate real SQL errors (such as
 * constraint violations) instead of silently swallowing them into memory.
 */
export async function canUsePostgres(): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;
  try {
    await dbQuery("SELECT 1");
    return true;
  } catch (error) {
    throw new ServiceUnavailableError(
      "PostgreSQL is configured but unavailable.",
      "DATABASE_UNAVAILABLE",
      { cause: error instanceof Error ? error.message : "Database connection failed" },
    );
  }
}

export async function getPersistenceMode(): Promise<"postgres" | "local-store"> {
  return (await canUsePostgres()) ? "postgres" : "local-store";
}

// =========================================================================
// Audit Events (append-only)
// =========================================================================
const INSERT_AUDIT_EVENT_SQL = `INSERT INTO audit_events (id, entity_type, entity_id, event_type, actor_address, payload, created_at)
   VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`;

function auditEventParams(event: AuditEvent): unknown[] {
  return [
    event.id,
    event.entityType,
    event.entityId,
    event.eventType,
    event.actorAddress,
    JSON.stringify(event.payload),
    event.createdAt,
  ];
}

export async function appendAuditEvent(
  event: AuditEvent,
  client?: PoolClient,
): Promise<void> {
  if (client) {
    await client.query(INSERT_AUDIT_EVENT_SQL, auditEventParams(event));
    return;
  }
  if (await canUsePostgres()) {
    await dbQuery(INSERT_AUDIT_EVENT_SQL, auditEventParams(event));
    return;
  }
  memoryStore.auditEvents.unshift(event);
  await persistLocalSnapshot();
}

export async function listAuditEvents(entityType?: string, entityId?: string): Promise<AuditEvent[]> {
  if (await canUsePostgres()) {
    const res =
      entityType && entityId
        ? await dbQuery(
            `SELECT * FROM audit_events WHERE entity_type = $1 AND entity_id = $2 ORDER BY created_at DESC LIMIT 200`,
            [entityType, entityId],
          )
        : await dbQuery(`SELECT * FROM audit_events ORDER BY created_at DESC LIMIT 200`);
    return res.rows.map((r) => ({
      id: String(r.id),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      eventType: String(r.event_type),
      actorAddress: r.actor_address ? String(r.actor_address) : null,
      payload: (r.payload as Record<string, unknown>) ?? {},
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  }
  return memoryStore.auditEvents.filter(
    (e) =>
      (!entityType || e.entityType === entityType) &&
      (!entityId || e.entityId === entityId),
  );
}

// =========================================================================
// Agreements
// =========================================================================
export async function saveAgreementRecord(record: AgreementRecord): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO agreements (
        id, parent_onchain_id, child_onchain_id, owner_address, provider_address,
        approver_address, status, current_version, active_version, current_agreement_hash,
        onchain_anchor_tx_hash, funded_verified, activated_at, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      ON CONFLICT (id) DO UPDATE SET
        child_onchain_id = EXCLUDED.child_onchain_id,
        status = EXCLUDED.status,
        current_version = EXCLUDED.current_version,
        active_version = EXCLUDED.active_version,
        current_agreement_hash = EXCLUDED.current_agreement_hash,
        onchain_anchor_tx_hash = EXCLUDED.onchain_anchor_tx_hash,
        funded_verified = EXCLUDED.funded_verified,
        activated_at = EXCLUDED.activated_at,
        updated_at = EXCLUDED.updated_at`,
      [
        record.id,
        record.parentOnchainId,
        record.childOnchainId,
        record.ownerAddress,
        record.providerAddress,
        record.approverAddress,
        record.status,
        record.currentVersion,
        record.activeVersion,
        record.currentAgreementHash,
        record.onchainAnchorTxHash,
        record.fundedVerified,
        record.activatedAt,
        record.createdAt,
        record.updatedAt,
      ],
    );
    return;
  }
  const idx = memoryStore.agreements.findIndex((a) => a.id === record.id);
  if (idx >= 0) {
    memoryStore.agreements[idx] = record;
  } else {
    memoryStore.agreements.unshift(record);
  }
  await persistLocalSnapshot();
}

export async function saveAgreementVersionRecord(version: AgreementVersion): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO agreement_versions (
        id, agreement_id, version, proposed_by, title, description,
        deliverables, acceptance_criteria, budget_stroops, payment_asset,
        start_date, submission_deadline, review_period_hours, revision_allowance,
        revision_window_hours, verification_category, verification_config,
        dispute_policy, change_summary, agreement_hash, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,$19,$20,$21)
      ON CONFLICT (agreement_id, version) DO NOTHING`,
      [
        version.id,
        version.agreementId,
        version.version,
        version.proposedBy,
        version.title,
        version.description,
        JSON.stringify(version.deliverables),
        JSON.stringify(version.acceptanceCriteria),
        version.budgetStroops,
        version.paymentAsset,
        version.startDate,
        version.submissionDeadline,
        version.reviewPeriodHours,
        version.revisionAllowance,
        version.revisionWindowHours,
        version.verificationCategory,
        JSON.stringify(version.verificationConfig),
        JSON.stringify(version.disputePolicy),
        version.changeSummary,
        version.agreementHash,
        version.createdAt,
      ],
    );
    for (const c of version.acceptanceCriteria) {
      await dbQuery(
        `INSERT INTO acceptance_criteria (agreement_id, version, criterion_key, title, description, required, verification_hint)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (agreement_id, version, criterion_key) DO NOTHING`,
        [
          version.agreementId,
          version.version,
          c.criterionKey,
          c.title,
          c.description,
          c.required,
          c.verificationHint ?? null,
        ],
      );
    }
    return;
  }
  await persistLocalSnapshot();
}

export async function saveAgreementConfirmationRecord(
  confirmation: AgreementConfirmation,
): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO agreement_confirmations (
        id, agreement_id, version, party_role, wallet_address, action, comment, agreement_hash, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        confirmation.id,
        confirmation.agreementId,
        confirmation.version,
        confirmation.partyRole,
        confirmation.walletAddress,
        confirmation.action,
        confirmation.comment,
        confirmation.agreementHash,
        confirmation.createdAt,
      ],
    );
    return;
  }
  await persistLocalSnapshot();
}

function mapPgAgreementRow(
  r: Record<string, unknown>,
  versions: AgreementVersion[],
  confirmations: AgreementConfirmation[],
): AgreementRecord {
  return {
    id: String(r.id),
    parentOnchainId: Number(r.parent_onchain_id),
    childOnchainId: r.child_onchain_id !== null ? Number(r.child_onchain_id) : null,
    ownerAddress: String(r.owner_address),
    providerAddress: String(r.provider_address),
    approverAddress: String(r.approver_address),
    status: r.status as AgreementRecord["status"],
    currentVersion: Number(r.current_version),
    activeVersion: r.active_version !== null ? Number(r.active_version) : null,
    currentAgreementHash: String(r.current_agreement_hash),
    onchainAnchorTxHash: r.onchain_anchor_tx_hash ? String(r.onchain_anchor_tx_hash) : null,
    fundedVerified: Boolean(r.funded_verified),
    activatedAt: r.activated_at ? new Date(r.activated_at as string).toISOString() : null,
    createdAt: new Date(r.created_at as string).toISOString(),
    updatedAt: new Date(r.updated_at as string).toISOString(),
    versions,
    confirmations,
  };
}

export async function getAgreementRecordById(id: string): Promise<AgreementRecord | null> {
  if (await canUsePostgres()) {
    const aRes = await dbQuery("SELECT * FROM agreements WHERE id = $1", [id]);
    const row = aRes.rows[0];
    if (!row) return null;
    const vRes = await dbQuery(
      "SELECT * FROM agreement_versions WHERE agreement_id = $1 ORDER BY version ASC",
      [id],
    );
    const cRes = await dbQuery(
      "SELECT * FROM agreement_confirmations WHERE agreement_id = $1 ORDER BY created_at ASC",
      [id],
    );
    const versions: AgreementVersion[] = vRes.rows.map((v) => ({
      id: String(v.id),
      agreementId: String(v.agreement_id),
      version: Number(v.version),
      proposedBy: String(v.proposed_by),
      title: String(v.title),
      description: String(v.description),
      deliverables: (v.deliverables as string[]) ?? [],
      acceptanceCriteria: (v.acceptance_criteria as AgreementVersion["acceptanceCriteria"]) ?? [],
      budgetStroops: String(v.budget_stroops),
      paymentAsset: String(v.payment_asset),
      startDate: new Date(v.start_date as string).toISOString(),
      submissionDeadline: new Date(v.submission_deadline as string).toISOString(),
      reviewPeriodHours: Number(v.review_period_hours),
      revisionAllowance: Number(v.revision_allowance),
      revisionWindowHours: Number(v.revision_window_hours),
      verificationCategory: v.verification_category as AgreementVersion["verificationCategory"],
      verificationConfig: v.verification_config as AgreementVersion["verificationConfig"],
      disputePolicy: v.dispute_policy as AgreementVersion["disputePolicy"],
      changeSummary: v.change_summary ? String(v.change_summary) : null,
      agreementHash: String(v.agreement_hash),
      createdAt: new Date(v.created_at as string).toISOString(),
    }));
    const confirmations: AgreementConfirmation[] = cRes.rows.map((c) => ({
      id: String(c.id),
      agreementId: String(c.agreement_id),
      version: Number(c.version),
      partyRole: c.party_role as "owner" | "provider",
      walletAddress: String(c.wallet_address),
      action: c.action as AgreementConfirmation["action"],
      comment: c.comment ? String(c.comment) : null,
      agreementHash: String(c.agreement_hash),
      createdAt: new Date(c.created_at as string).toISOString(),
    }));
    return mapPgAgreementRow(row, versions, confirmations);
  }
  return memoryStore.agreements.find((a) => a.id === id) ?? null;
}

export async function getAgreementRecordByChildId(
  childOnchainId: number,
): Promise<AgreementRecord | null> {
  if (await canUsePostgres()) {
    const res = await dbQuery<{ id: string }>(
      "SELECT id FROM agreements WHERE child_onchain_id = $1",
      [childOnchainId],
    );
    if (res.rows[0]?.id) {
      return getAgreementRecordById(res.rows[0].id);
    }
    return null;
  }
  return memoryStore.agreements.find((a) => a.childOnchainId === childOnchainId) ?? null;
}

export async function listAgreementRecords(filters?: {
  ownerAddress?: string;
  providerAddress?: string;
  parentOnchainId?: number;
  status?: string;
}): Promise<AgreementRecord[]> {
  if (await canUsePostgres()) {
    const res = await dbQuery<{ id: string }>(
      "SELECT id FROM agreements ORDER BY updated_at DESC LIMIT 100",
    );
    const loaded = await Promise.all(res.rows.map((r) => getAgreementRecordById(r.id)));
    return loaded
      .filter((a): a is AgreementRecord => a !== null)
      .filter(
        (a) =>
          (!filters?.ownerAddress || a.ownerAddress === filters.ownerAddress) &&
          (!filters?.providerAddress || a.providerAddress === filters.providerAddress) &&
          (!filters?.parentOnchainId || a.parentOnchainId === filters.parentOnchainId) &&
          (!filters?.status || a.status === filters.status),
      );
  }
  return memoryStore.agreements.filter(
    (a) =>
      (!filters?.ownerAddress || a.ownerAddress === filters.ownerAddress) &&
      (!filters?.providerAddress || a.providerAddress === filters.providerAddress) &&
      (!filters?.parentOnchainId || a.parentOnchainId === filters.parentOnchainId) &&
      (!filters?.status || a.status === filters.status),
  );
}

// =========================================================================
// Verification Jobs, Reports, Founder Reviews & Decisions
// =========================================================================
export async function getVerificationJobByKey(key: string): Promise<VerificationJob | null> {
  if (await canUsePostgres()) {
    const res = await dbQuery("SELECT * FROM verification_jobs WHERE idempotency_key = $1", [key]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      idempotencyKey: String(r.idempotency_key),
      agreementId: r.agreement_id ? String(r.agreement_id) : null,
      childOnchainId: Number(r.child_onchain_id),
      submissionVersion: Number(r.submission_version),
      evidenceHash: String(r.evidence_hash),
      status: r.status as VerificationJob["status"],
      attempts: Number(r.attempts),
      lastError: r.last_error ? String(r.last_error) : null,
      createdAt: new Date(r.created_at as string).toISOString(),
      updatedAt: new Date(r.updated_at as string).toISOString(),
    };
  }
  return memoryStore.verificationJobs.find((j) => j.idempotencyKey === key) ?? null;
}

export async function saveVerificationJob(job: VerificationJob): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO verification_jobs (
        id, idempotency_key, agreement_id, child_onchain_id, submission_version,
        evidence_hash, status, attempts, last_error, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (idempotency_key) DO UPDATE SET
        status = EXCLUDED.status,
        attempts = EXCLUDED.attempts,
        last_error = EXCLUDED.last_error,
        updated_at = EXCLUDED.updated_at`,
      [
        job.id,
        job.idempotencyKey,
        job.agreementId,
        job.childOnchainId,
        job.submissionVersion,
        job.evidenceHash,
        job.status,
        job.attempts,
        job.lastError,
        job.createdAt,
        job.updatedAt,
      ],
    );
    return;
  }
  const idx = memoryStore.verificationJobs.findIndex(
    (j) => j.idempotencyKey === job.idempotencyKey,
  );
  if (idx >= 0) memoryStore.verificationJobs[idx] = job;
  else memoryStore.verificationJobs.unshift(job);
  await persistLocalSnapshot();
}

export async function saveVerificationReport(report: AiVerificationReport): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO verification_reports (
        id, job_id, agreement_id, child_onchain_id, submission_version,
        category, verdict, confidence, criteria_results, supporting_evidence,
        identified_shortcomings, explanation, provider_name, model_name,
        evaluated_evidence_hash, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16)`,
      [
        report.id,
        report.jobId,
        report.agreementId,
        report.childOnchainId,
        report.submissionVersion,
        report.category,
        report.verdict,
        report.confidence,
        JSON.stringify(report.criteriaResults),
        JSON.stringify(report.supportingEvidence),
        JSON.stringify(report.identifiedShortcomings),
        report.explanation,
        report.providerName,
        report.modelName,
        report.evaluatedEvidenceHash,
        report.createdAt,
      ],
    );
    await dbQuery(
      `INSERT INTO ai_verdicts (report_id, child_onchain_id, submission_version, verdict, confidence, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        report.id,
        report.childOnchainId,
        report.submissionVersion,
        report.verdict,
        report.confidence,
        report.createdAt,
      ],
    );
    return;
  }
  memoryStore.verificationReports.unshift(report);
  await persistLocalSnapshot();
}

export async function listVerificationReports(childOnchainId?: number): Promise<AiVerificationReport[]> {
  if (await canUsePostgres()) {
    const res = childOnchainId
      ? await dbQuery(
          `SELECT * FROM verification_reports WHERE child_onchain_id = $1 ORDER BY created_at DESC`,
          [childOnchainId],
        )
      : await dbQuery(`SELECT * FROM verification_reports ORDER BY created_at DESC LIMIT 100`);
    return res.rows.map((r) => ({
      id: String(r.id),
      jobId: String(r.job_id),
      agreementId: r.agreement_id ? String(r.agreement_id) : null,
      childOnchainId: Number(r.child_onchain_id),
      submissionVersion: Number(r.submission_version),
      category: r.category as AiVerificationReport["category"],
      verdict: r.verdict as AiVerificationReport["verdict"],
      confidence: Number(r.confidence),
      criteriaResults: (r.criteria_results as AiVerificationReport["criteriaResults"]) ?? [],
      supportingEvidence: (r.supporting_evidence as string[]) ?? [],
      identifiedShortcomings: (r.identified_shortcomings as string[]) ?? [],
      explanation: String(r.explanation),
      providerName: String(r.provider_name),
      modelName: String(r.model_name),
      evaluatedEvidenceHash: String(r.evaluated_evidence_hash),
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  }
  return childOnchainId
    ? memoryStore.verificationReports.filter((r) => r.childOnchainId === childOnchainId)
    : memoryStore.verificationReports;
}

export async function saveFounderReview(review: FounderReviewRecord): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO founder_reviews (
        id, agreement_id, child_onchain_id, submission_version, approver_address,
        verdict, reason, unmet_criteria, evidence_refs, is_reassessment,
        supersedes_review_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12)`,
      [
        review.id,
        review.agreementId,
        review.childOnchainId,
        review.submissionVersion,
        review.approverAddress,
        review.verdict,
        review.reason,
        JSON.stringify(review.unmetCriteria),
        JSON.stringify(review.evidenceRefs),
        review.isReassessment,
        review.supersedesReviewId,
        review.createdAt,
      ],
    );
    return;
  }
  memoryStore.founderReviews.unshift(review);
  await persistLocalSnapshot();
}

export async function listFounderReviews(childOnchainId?: number): Promise<FounderReviewRecord[]> {
  if (await canUsePostgres()) {
    const res = childOnchainId
      ? await dbQuery(
          `SELECT * FROM founder_reviews WHERE child_onchain_id = $1 ORDER BY created_at DESC`,
          [childOnchainId],
        )
      : await dbQuery(`SELECT * FROM founder_reviews ORDER BY created_at DESC LIMIT 100`);
    return res.rows.map((r) => ({
      id: String(r.id),
      agreementId: r.agreement_id ? String(r.agreement_id) : null,
      childOnchainId: Number(r.child_onchain_id),
      submissionVersion: Number(r.submission_version),
      approverAddress: String(r.approver_address),
      verdict: r.verdict as FounderReviewRecord["verdict"],
      reason: String(r.reason),
      unmetCriteria: (r.unmet_criteria as string[]) ?? [],
      evidenceRefs: (r.evidence_refs as string[]) ?? [],
      isReassessment: Boolean(r.is_reassessment),
      supersedesReviewId: r.supersedes_review_id ? String(r.supersedes_review_id) : null,
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  }
  return childOnchainId
    ? memoryStore.founderReviews.filter((r) => r.childOnchainId === childOnchainId)
    : memoryStore.founderReviews;
}

export async function saveVerificationDecision(
  decision: VerificationDecisionRecord,
): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO verification_decisions (
        id, agreement_id, child_onchain_id, submission_version, submission_status,
        founder_status, ai_status, overall_status, dispute_status, settlement_status,
        founder_review_id, ai_report_id, rationale, decided_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        decision.id,
        decision.agreementId,
        decision.childOnchainId,
        decision.submissionVersion,
        decision.submissionStatus,
        decision.founderStatus,
        decision.aiStatus,
        decision.overallStatus,
        decision.disputeStatus,
        decision.settlementStatus,
        decision.founderReviewId,
        decision.aiReportId,
        decision.rationale,
        decision.decidedAt,
      ],
    );
    return;
  }
  memoryStore.decisions.unshift(decision);
  await persistLocalSnapshot();
}

export async function listVerificationDecisions(
  childOnchainId?: number,
): Promise<VerificationDecisionRecord[]> {
  if (await canUsePostgres()) {
    const res = childOnchainId
      ? await dbQuery(
          `SELECT * FROM verification_decisions WHERE child_onchain_id = $1 ORDER BY decided_at DESC, id DESC`,
          [childOnchainId],
        )
      : await dbQuery(`SELECT * FROM verification_decisions ORDER BY decided_at DESC, id DESC LIMIT 100`);
    return res.rows.map((r) => ({
      id: String(r.id),
      agreementId: r.agreement_id ? String(r.agreement_id) : null,
      childOnchainId: Number(r.child_onchain_id),
      submissionVersion: Number(r.submission_version),
      submissionStatus: String(r.submission_status),
      founderStatus: r.founder_status as VerificationDecisionRecord["founderStatus"],
      aiStatus: r.ai_status as VerificationDecisionRecord["aiStatus"],
      overallStatus: r.overall_status as VerificationDecisionRecord["overallStatus"],
      disputeStatus: r.dispute_status as VerificationDecisionRecord["disputeStatus"],
      settlementStatus: r.settlement_status as VerificationDecisionRecord["settlementStatus"],
      founderReviewId: r.founder_review_id ? String(r.founder_review_id) : null,
      aiReportId: r.ai_report_id ? String(r.ai_report_id) : null,
      rationale: String(r.rationale),
      decidedAt: new Date(r.decided_at as string).toISOString(),
    }));
  }
  return childOnchainId
    ? memoryStore.decisions.filter((d) => d.childOnchainId === childOnchainId)
    : memoryStore.decisions;
}

// =========================================================================
// Deadlines, Timeouts, Revisions, Enhanced Disputes & Reputation Facts
// =========================================================================
export async function saveDeadlineEvent(event: DeadlineEvent): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO deadline_events (
        id, idempotency_key, agreement_id, child_onchain_id, deadline_type,
        due_at, status, triggered_at, notes, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (idempotency_key) DO UPDATE SET
        status = EXCLUDED.status,
        triggered_at = EXCLUDED.triggered_at,
        notes = EXCLUDED.notes`,
      [
        event.id,
        event.idempotencyKey,
        event.agreementId,
        event.childOnchainId,
        event.deadlineType,
        event.dueAt,
        event.status,
        event.triggeredAt,
        event.notes,
        event.createdAt,
      ],
    );
    return;
  }
  const idx = memoryStore.deadlineEvents.findIndex(
    (d) => d.idempotencyKey === event.idempotencyKey,
  );
  if (idx >= 0) memoryStore.deadlineEvents[idx] = event;
  else memoryStore.deadlineEvents.unshift(event);
  await persistLocalSnapshot();
}

export async function listDeadlineEvents(childOnchainId?: number): Promise<DeadlineEvent[]> {
  if (await canUsePostgres()) {
    const res = childOnchainId
      ? await dbQuery(
          `SELECT * FROM deadline_events WHERE child_onchain_id = $1 ORDER BY due_at ASC`,
          [childOnchainId],
        )
      : await dbQuery(`SELECT * FROM deadline_events ORDER BY due_at ASC LIMIT 200`);
    return res.rows.map((r) => ({
      id: String(r.id),
      idempotencyKey: String(r.idempotency_key),
      agreementId: r.agreement_id ? String(r.agreement_id) : null,
      childOnchainId: Number(r.child_onchain_id),
      deadlineType: r.deadline_type as DeadlineEvent["deadlineType"],
      dueAt: new Date(r.due_at as string).toISOString(),
      status: r.status as DeadlineEvent["status"],
      triggeredAt: r.triggered_at ? new Date(r.triggered_at as string).toISOString() : null,
      notes: r.notes ? String(r.notes) : null,
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  }
  return childOnchainId
    ? memoryStore.deadlineEvents.filter((d) => d.childOnchainId === childOnchainId)
    : memoryStore.deadlineEvents;
}

export async function saveReviewTimeout(record: ReviewTimeoutRecord): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO review_timeouts (
        id, deadline_event_id, agreement_id, child_onchain_id, submission_version,
        approver_address, due_at, detected_at, resolution_action, resolved_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        record.id,
        record.deadlineEventId,
        record.agreementId,
        record.childOnchainId,
        record.submissionVersion,
        record.approverAddress,
        record.dueAt,
        record.detectedAt,
        record.resolutionAction,
        record.resolvedAt,
      ],
    );
    return;
  }
  memoryStore.reviewTimeouts.unshift(record);
  await persistLocalSnapshot();
}

export async function listReviewTimeouts(): Promise<ReviewTimeoutRecord[]> {
  if (await canUsePostgres()) {
    const res = await dbQuery(`SELECT * FROM review_timeouts ORDER BY detected_at DESC LIMIT 100`);
    return res.rows.map((r) => ({
      id: String(r.id),
      deadlineEventId: r.deadline_event_id ? String(r.deadline_event_id) : null,
      agreementId: r.agreement_id ? String(r.agreement_id) : null,
      childOnchainId: Number(r.child_onchain_id),
      submissionVersion: Number(r.submission_version),
      approverAddress: String(r.approver_address),
      dueAt: new Date(r.due_at as string).toISOString(),
      detectedAt: new Date(r.detected_at as string).toISOString(),
      resolutionAction: String(r.resolution_action),
      resolvedAt: r.resolved_at ? new Date(r.resolved_at as string).toISOString() : null,
    }));
  }
  return memoryStore.reviewTimeouts;
}

export async function saveRevisionRecord(record: RevisionRecord): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO revision_history (
        id, agreement_id, child_onchain_id, submission_version, requested_by,
        reason, revision_deadline, resubmitted_version, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        record.id,
        record.agreementId,
        record.childOnchainId,
        record.submissionVersion,
        record.requestedBy,
        record.reason,
        record.revisionDeadline,
        record.resubmittedVersion,
        record.createdAt,
      ],
    );
    return;
  }
  memoryStore.revisions.unshift(record);
  await persistLocalSnapshot();
}

export async function listRevisionRecords(childOnchainId?: number): Promise<RevisionRecord[]> {
  if (await canUsePostgres()) {
    const res = childOnchainId
      ? await dbQuery(
          `SELECT * FROM revision_history WHERE child_onchain_id = $1 ORDER BY created_at DESC`,
          [childOnchainId],
        )
      : await dbQuery(`SELECT * FROM revision_history ORDER BY created_at DESC LIMIT 100`);
    return res.rows.map((r) => ({
      id: String(r.id),
      agreementId: r.agreement_id ? String(r.agreement_id) : null,
      childOnchainId: Number(r.child_onchain_id),
      submissionVersion: Number(r.submission_version),
      requestedBy: String(r.requested_by),
      reason: String(r.reason),
      revisionDeadline: r.revision_deadline
        ? new Date(r.revision_deadline as string).toISOString()
        : null,
      resubmittedVersion:
        r.resubmitted_version !== null ? Number(r.resubmitted_version) : null,
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  }
  return childOnchainId
    ? memoryStore.revisions.filter((r) => r.childOnchainId === childOnchainId)
    : memoryStore.revisions;
}

export async function saveEnhancedDispute(dispute: EnhancedDisputeRecord): Promise<void> {
  // Keep supplemental metadata fields (triggerSource, evidenceRefs, etc.) cached in-process
  // for migration 001's `disputes` table columns.
  const idx = memoryStore.disputes.findIndex((d) => d.id === dispute.id);
  if (idx >= 0) memoryStore.disputes[idx] = dispute;
  else memoryStore.disputes.unshift(dispute);

  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO disputes (
        id, child_onchain_id, raised_by, dispute_reason, resolution, resolved_by,
        resolution_notes, status, created_at, resolved_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (id) DO UPDATE SET
        resolution = EXCLUDED.resolution,
        resolved_by = EXCLUDED.resolved_by,
        resolution_notes = EXCLUDED.resolution_notes,
        status = EXCLUDED.status,
        resolved_at = EXCLUDED.resolved_at`,
      [
        dispute.id,
        dispute.childOnchainId,
        dispute.raisedBy,
        dispute.reason,
        dispute.outcome === "release_payment"
          ? "ReleasePayment"
          : dispute.outcome === "uphold_rejection"
            ? "UpholdRejection"
            : null,
        dispute.resolverAddress,
        dispute.resolutionReason,
        dispute.status === "resolved" ? "resolved" : "open",
        dispute.createdAt,
        dispute.resolvedAt,
      ],
    );
    return;
  }
  await persistLocalSnapshot();
}

export async function listEnhancedDisputes(
  childOnchainId?: number,
): Promise<EnhancedDisputeRecord[]> {
  if (await canUsePostgres()) {
    const res = childOnchainId
      ? await dbQuery(
          `SELECT * FROM disputes WHERE child_onchain_id = $1 ORDER BY created_at DESC`,
          [childOnchainId],
        )
      : await dbQuery(`SELECT * FROM disputes ORDER BY created_at DESC LIMIT 200`);
    const memById = new Map(memoryStore.disputes.map((d) => [d.id, d]));
    return res.rows.map((r) => {
      const id = String(r.id);
      const extra = memById.get(id);
      const resolution = r.resolution ? String(r.resolution) : null;
      const outcome: EnhancedDisputeRecord["outcome"] =
        extra?.outcome ??
        (resolution === "ReleasePayment"
          ? "release_payment"
          : resolution === "UpholdRejection"
            ? "uphold_rejection"
            : null);
      return {
        id,
        childOnchainId: Number(r.child_onchain_id),
        agreementId: extra?.agreementId ?? null,
        agreementVersion: extra?.agreementVersion ?? null,
        raisedBy: String(r.raised_by),
        reason: String(r.dispute_reason),
        triggerSource: extra?.triggerSource ?? "provider_challenge",
        founderReviewId: extra?.founderReviewId ?? null,
        aiReportId: extra?.aiReportId ?? null,
        evidenceRefs: extra?.evidenceRefs ?? [],
        status:
          String(r.status) === "resolved"
            ? "resolved"
            : extra?.status ?? "open",
        outcome,
        resolverAddress: r.resolved_by ? String(r.resolved_by) : null,
        resolutionReason: r.resolution_notes ? String(r.resolution_notes) : null,
        createdAt: new Date(r.created_at as string).toISOString(),
        resolvedAt: r.resolved_at
          ? new Date(r.resolved_at as string).toISOString()
          : null,
      };
    });
  }
  return childOnchainId
    ? memoryStore.disputes.filter((d) => d.childOnchainId === childOnchainId)
    : memoryStore.disputes;
}

export async function saveReputationFact(fact: ReputationFact): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO reputation_facts (
        id, wallet_address, fact_type, child_onchain_id, amount_stroops,
        verified_source, reference_id, recorded_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (wallet_address, fact_type, reference_id) DO NOTHING`,
      [
        fact.id,
        fact.walletAddress,
        fact.factType,
        fact.childOnchainId,
        fact.amountStroops,
        fact.verifiedSource,
        fact.referenceId,
        fact.recordedAt,
      ],
    );
    return;
  }
  const exists = memoryStore.reputationFacts.some(
    (f) =>
      f.walletAddress === fact.walletAddress &&
      f.factType === fact.factType &&
      f.referenceId === fact.referenceId,
  );
  if (!exists) {
    memoryStore.reputationFacts.unshift(fact);
    await persistLocalSnapshot();
  }
}

export async function listReputationFacts(walletAddress?: string): Promise<ReputationFact[]> {
  if (await canUsePostgres()) {
    const res = walletAddress
      ? await dbQuery(
          `SELECT * FROM reputation_facts WHERE wallet_address = $1 ORDER BY recorded_at DESC`,
          [walletAddress],
        )
      : await dbQuery(`SELECT * FROM reputation_facts ORDER BY recorded_at DESC LIMIT 200`);
    return res.rows.map((r) => ({
      id: String(r.id),
      walletAddress: String(r.wallet_address),
      factType: r.fact_type as ReputationFact["factType"],
      childOnchainId: r.child_onchain_id !== null ? Number(r.child_onchain_id) : null,
      amountStroops: r.amount_stroops !== null ? String(r.amount_stroops) : null,
      verifiedSource: r.verified_source as ReputationFact["verifiedSource"],
      referenceId: String(r.reference_id),
      recordedAt: new Date(r.recorded_at as string).toISOString(),
    }));
  }
  return walletAddress
    ? memoryStore.reputationFacts.filter((f) => f.walletAddress === walletAddress)
    : memoryStore.reputationFacts;
}
