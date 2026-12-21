-- AUREON Phase 2 Schema Migration
-- Adds Agreements, Dual Verification (Founder + AI), Decision Engine,
-- Deadline & Timeout tracking, Dispute Evidence links, and Reputation Facts.
-- IMPORTANT: Soroban remains the authoritative source for on-chain financial state.
-- Zero private keys or AI secrets may ever be stored in PostgreSQL.

CREATE TABLE IF NOT EXISTS agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_onchain_id BIGINT NOT NULL CHECK (parent_onchain_id > 0),
  child_onchain_id BIGINT UNIQUE CHECK (child_onchain_id IS NULL OR child_onchain_id > 0),
  owner_address TEXT NOT NULL CHECK (owner_address ~ '^G[A-Z2-7]{55}$'),
  provider_address TEXT NOT NULL CHECK (provider_address ~ '^G[A-Z2-7]{55}$'),
  approver_address TEXT NOT NULL CHECK (approver_address ~ '^G[A-Z2-7]{55}$'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN (
      'draft',
      'proposed',
      'modification_requested',
      'confirmed',
      'active',
      'amendment_proposed',
      'completed',
      'disputed',
      'cancelled'
    )
  ),
  current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version > 0),
  active_version INTEGER CHECK (active_version IS NULL OR active_version > 0),
  current_agreement_hash TEXT NOT NULL CHECK (current_agreement_hash ~ '^[0-9a-f]{64}$'),
  onchain_anchor_tx_hash TEXT CHECK (onchain_anchor_tx_hash IS NULL OR onchain_anchor_tx_hash ~ '^[0-9a-f]{64}$'),
  funded_verified BOOLEAN NOT NULL DEFAULT FALSE,
  activated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agreements_parent ON agreements(parent_onchain_id);
CREATE INDEX IF NOT EXISTS idx_agreements_child ON agreements(child_onchain_id);
CREATE INDEX IF NOT EXISTS idx_agreements_owner ON agreements(owner_address);
CREATE INDEX IF NOT EXISTS idx_agreements_provider ON agreements(provider_address);
CREATE INDEX IF NOT EXISTS idx_agreements_status ON agreements(status);

CREATE TABLE IF NOT EXISTS agreement_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES agreements(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  proposed_by TEXT NOT NULL CHECK (proposed_by ~ '^G[A-Z2-7]{55}$'),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  description TEXT NOT NULL,
  deliverables JSONB NOT NULL DEFAULT '[]'::jsonb,
  acceptance_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  budget_stroops NUMERIC(39, 0) NOT NULL CHECK (budget_stroops > 0),
  payment_asset TEXT NOT NULL CHECK (payment_asset ~ '^[GC][A-Z2-7]{55}$'),
  start_date TIMESTAMPTZ NOT NULL,
  submission_deadline TIMESTAMPTZ NOT NULL,
  review_period_hours INTEGER NOT NULL DEFAULT 120 CHECK (review_period_hours > 0),
  revision_allowance INTEGER NOT NULL DEFAULT 2 CHECK (revision_allowance >= 0),
  revision_window_hours INTEGER NOT NULL DEFAULT 72 CHECK (revision_window_hours > 0),
  verification_category TEXT NOT NULL CHECK (
    verification_category IN (
      'software_development',
      'research_analysis',
      'content_writing',
      'design',
      'general'
    )
  ),
  verification_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  dispute_policy JSONB NOT NULL DEFAULT '{}'::jsonb,
  change_summary TEXT,
  agreement_hash TEXT NOT NULL CHECK (agreement_hash ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agreement_id, version)
);
CREATE INDEX IF NOT EXISTS idx_agreement_versions_agreement ON agreement_versions(agreement_id);

CREATE TABLE IF NOT EXISTS agreement_confirmations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES agreements(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  party_role TEXT NOT NULL CHECK (party_role IN ('owner', 'provider')),
  wallet_address TEXT NOT NULL CHECK (wallet_address ~ '^G[A-Z2-7]{55}$'),
  action TEXT NOT NULL CHECK (action IN ('confirmed', 'modification_requested', 'rejected')),
  comment TEXT,
  agreement_hash TEXT NOT NULL CHECK (agreement_hash ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agreement_confirmations_lookup ON agreement_confirmations(agreement_id, version);

CREATE TABLE IF NOT EXISTS acceptance_criteria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES agreements(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  criterion_key TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  required BOOLEAN NOT NULL DEFAULT TRUE,
  verification_hint TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agreement_id, version, criterion_key)
);

CREATE TABLE IF NOT EXISTS verification_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  agreement_id UUID REFERENCES agreements(id) ON DELETE SET NULL,
  child_onchain_id BIGINT NOT NULL CHECK (child_onchain_id > 0),
  submission_version INTEGER NOT NULL CHECK (submission_version > 0),
  evidence_hash TEXT NOT NULL CHECK (evidence_hash ~ '^[0-9a-f]{64}$'),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_verification_jobs_child ON verification_jobs(child_onchain_id, submission_version);

CREATE TABLE IF NOT EXISTS verification_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID REFERENCES verification_jobs(id) ON DELETE SET NULL,
  agreement_id UUID REFERENCES agreements(id) ON DELETE SET NULL,
  child_onchain_id BIGINT NOT NULL CHECK (child_onchain_id > 0),
  submission_version INTEGER NOT NULL CHECK (submission_version > 0),
  category TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('APPROVED', 'REJECTED', 'INCONCLUSIVE')),
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  criteria_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  supporting_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  identified_shortcomings JSONB NOT NULL DEFAULT '[]'::jsonb,
  explanation TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  model_name TEXT NOT NULL,
  evaluated_evidence_hash TEXT NOT NULL CHECK (evaluated_evidence_hash ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_verification_reports_child ON verification_reports(child_onchain_id, submission_version);

-- Append-only founder/approver review records (never mutated silently)
CREATE TABLE IF NOT EXISTS founder_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID REFERENCES agreements(id) ON DELETE SET NULL,
  child_onchain_id BIGINT NOT NULL CHECK (child_onchain_id > 0),
  submission_version INTEGER NOT NULL CHECK (submission_version > 0),
  approver_address TEXT NOT NULL CHECK (approver_address ~ '^G[A-Z2-7]{55}$'),
  verdict TEXT NOT NULL CHECK (verdict IN ('APPROVED', 'REJECTED')),
  reason TEXT NOT NULL,
  unmet_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_reassessment BOOLEAN NOT NULL DEFAULT FALSE,
  supersedes_review_id UUID REFERENCES founder_reviews(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_founder_reviews_child ON founder_reviews(child_onchain_id, submission_version);

CREATE TABLE IF NOT EXISTS ai_verdicts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL UNIQUE REFERENCES verification_reports(id) ON DELETE CASCADE,
  child_onchain_id BIGINT NOT NULL CHECK (child_onchain_id > 0),
  submission_version INTEGER NOT NULL CHECK (submission_version > 0),
  verdict TEXT NOT NULL CHECK (verdict IN ('APPROVED', 'REJECTED', 'INCONCLUSIVE')),
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS verification_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID REFERENCES agreements(id) ON DELETE SET NULL,
  child_onchain_id BIGINT NOT NULL CHECK (child_onchain_id > 0),
  submission_version INTEGER NOT NULL CHECK (submission_version > 0),
  submission_status TEXT NOT NULL,
  founder_status TEXT NOT NULL CHECK (founder_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  ai_status TEXT NOT NULL CHECK (ai_status IN ('PENDING', 'APPROVED', 'REJECTED', 'INCONCLUSIVE')),
  overall_status TEXT NOT NULL CHECK (
    overall_status IN (
      'AWAITING_VERIFICATION',
      'ELIGIBLE_FOR_SETTLEMENT',
      'REJECTED_REVISION_OR_DISPUTE',
      'DISPUTE_ESCALATION',
      'HUMAN_REVIEW_REQUIRED'
    )
  ),
  dispute_status TEXT NOT NULL DEFAULT 'NONE' CHECK (dispute_status IN ('NONE', 'OPEN', 'RESOLVED')),
  settlement_status TEXT NOT NULL DEFAULT 'LOCKED' CHECK (settlement_status IN ('LOCKED', 'ELIGIBLE', 'SETTLED', 'REFUNDED')),
  founder_review_id UUID REFERENCES founder_reviews(id) ON DELETE SET NULL,
  ai_report_id UUID REFERENCES verification_reports(id) ON DELETE SET NULL,
  rationale TEXT NOT NULL,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_verification_decisions_child ON verification_decisions(child_onchain_id, submission_version);

CREATE TABLE IF NOT EXISTS deadline_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  agreement_id UUID REFERENCES agreements(id) ON DELETE SET NULL,
  child_onchain_id BIGINT NOT NULL CHECK (child_onchain_id > 0),
  deadline_type TEXT NOT NULL CHECK (deadline_type IN ('submission', 'review', 'revision', 'dispute_raise', 'dispute_evidence', 'dispute_resolution')),
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'reminded', 'met', 'missed', 'cancelled')),
  triggered_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_deadline_events_due ON deadline_events(status, due_at);

CREATE TABLE IF NOT EXISTS review_timeouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deadline_event_id UUID REFERENCES deadline_events(id) ON DELETE SET NULL,
  agreement_id UUID REFERENCES agreements(id) ON DELETE SET NULL,
  child_onchain_id BIGINT NOT NULL CHECK (child_onchain_id > 0),
  submission_version INTEGER NOT NULL CHECK (submission_version > 0),
  approver_address TEXT NOT NULL CHECK (approver_address ~ '^G[A-Z2-7]{55}$'),
  due_at TIMESTAMPTZ NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolution_action TEXT NOT NULL DEFAULT 'escalated_for_review',
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS revision_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID REFERENCES agreements(id) ON DELETE SET NULL,
  child_onchain_id BIGINT NOT NULL CHECK (child_onchain_id > 0),
  submission_version INTEGER NOT NULL CHECK (submission_version > 0),
  requested_by TEXT NOT NULL CHECK (requested_by ~ '^G[A-Z2-7]{55}$'),
  reason TEXT NOT NULL,
  revision_deadline TIMESTAMPTZ,
  resubmitted_version INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dispute_evidence_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id UUID NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  agreement_id UUID REFERENCES agreements(id) ON DELETE SET NULL,
  agreement_version INTEGER,
  evidence_id UUID REFERENCES evidence_metadata(id) ON DELETE SET NULL,
  founder_review_id UUID REFERENCES founder_reviews(id) ON DELETE SET NULL,
  ai_report_id UUID REFERENCES verification_reports(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reputation_facts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address TEXT NOT NULL CHECK (wallet_address ~ '^[GC][A-Z2-7]{55}$'),
  fact_type TEXT NOT NULL CHECK (
    fact_type IN (
      'assignment_completed',
      'submission_accepted',
      'submission_rejected',
      'revision_succeeded',
      'deadline_met',
      'deadline_missed',
      'review_timeout_missed',
      'dispute_resolved_release',
      'dispute_resolved_uphold',
      'settlement_received'
    )
  ),
  child_onchain_id BIGINT,
  amount_stroops NUMERIC(39, 0),
  verified_source TEXT NOT NULL CHECK (verified_source IN ('soroban', 'dual_verification', 'deadline_engine', 'dispute_resolver')),
  reference_id TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (wallet_address, fact_type, reference_id)
);
CREATE INDEX IF NOT EXISTS idx_reputation_facts_wallet ON reputation_facts(wallet_address);

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_address TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_events_entity ON audit_events(entity_type, entity_id);
