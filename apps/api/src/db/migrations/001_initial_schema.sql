-- AUREON Initial PostgreSQL Schema
-- IMPORTANT: The Soroban smart contract is the single source of truth for on-chain
-- financial state. Tables below provide indexing, off-chain metadata, evidence
-- references, agent registry, notifications, and audit history.
-- NEVER store wallet private keys or seed phrases in any table.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID REFERENCES organisations(id) ON DELETE SET NULL,
  wallet_address TEXT NOT NULL UNIQUE CHECK (wallet_address ~ '^G[A-Z2-7]{55}$'),
  display_name TEXT CHECK (display_name IS NULL OR char_length(display_name) <= 100),
  email TEXT UNIQUE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'operator', 'approver', 'provider', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address TEXT NOT NULL CHECK (wallet_address ~ '^G[A-Z2-7]{55}$'),
  nonce TEXT NOT NULL UNIQUE,
  message TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wallet_challenges_wallet ON wallet_challenges(wallet_address);
CREATE INDEX IF NOT EXISTS idx_wallet_challenges_expires ON wallet_challenges(expires_at);

CREATE TABLE IF NOT EXISTS agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID REFERENCES organisations(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  wallet_address TEXT NOT NULL UNIQUE CHECK (wallet_address ~ '^[GC][A-Z2-7]{55}$'),
  role TEXT NOT NULL CHECK (role IN ('orchestrator', 'provider', 'approver', 'validator', 'external')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'retired')),
  description TEXT,
  endpoint_url TEXT,
  a2a_card_url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT CHECK (created_by IS NULL OR created_by ~ '^G[A-Z2-7]{55}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agents_role ON agents(role);
CREATE INDEX IF NOT EXISTS idx_agents_status ON agents(status);

CREATE TABLE IF NOT EXISTS agent_capabilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  capability TEXT NOT NULL CHECK (char_length(capability) BETWEEN 2 AND 80),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agent_id, capability)
);
CREATE INDEX IF NOT EXISTS idx_agent_capabilities_capability ON agent_capabilities(capability);

-- Indexed mirror of on-chain parent orders (non-authoritative; Soroban is source of truth)
CREATE TABLE IF NOT EXISTS parent_orders (
  onchain_id BIGINT PRIMARY KEY CHECK (onchain_id > 0),
  organisation_id UUID REFERENCES organisations(id) ON DELETE SET NULL,
  title TEXT,
  description TEXT,
  contract_id TEXT NOT NULL CHECK (contract_id ~ '^C[A-Z2-7]{55}$'),
  network TEXT NOT NULL DEFAULT 'testnet',
  owner_address TEXT NOT NULL CHECK (owner_address ~ '^[GC][A-Z2-7]{55}$'),
  approver_address TEXT NOT NULL CHECK (approver_address ~ '^[GC][A-Z2-7]{55}$'),
  token_address TEXT CHECK (token_address IS NULL OR token_address ~ '^[GC][A-Z2-7]{55}$'),
  total_budget_stroops NUMERIC(39, 0) NOT NULL CHECK (total_budget_stroops > 0),
  funded_amount_stroops NUMERIC(39, 0) NOT NULL DEFAULT 0 CHECK (funded_amount_stroops >= 0),
  allocated_budget_stroops NUMERIC(39, 0) NOT NULL DEFAULT 0 CHECK (allocated_budget_stroops >= 0),
  settled_amount_stroops NUMERIC(39, 0) NOT NULL DEFAULT 0 CHECK (settled_amount_stroops >= 0),
  refunded_amount_stroops NUMERIC(39, 0) NOT NULL DEFAULT 0 CHECK (refunded_amount_stroops >= 0),
  open_child_count INTEGER NOT NULL DEFAULT 0 CHECK (open_child_count >= 0),
  status TEXT NOT NULL CHECK (status IN ('Active', 'Closed')),
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_parent_orders_owner ON parent_orders(owner_address);
CREATE INDEX IF NOT EXISTS idx_parent_orders_approver ON parent_orders(approver_address);
CREATE INDEX IF NOT EXISTS idx_parent_orders_status ON parent_orders(status);

-- Indexed mirror of on-chain child orders (non-authoritative; Soroban is source of truth)
CREATE TABLE IF NOT EXISTS child_orders (
  onchain_id BIGINT PRIMARY KEY CHECK (onchain_id > 0),
  parent_onchain_id BIGINT NOT NULL REFERENCES parent_orders(onchain_id) ON DELETE CASCADE,
  assigned_agent_id UUID REFERENCES agents(id) ON DELETE SET NULL,
  title TEXT,
  task_description TEXT,
  provider_address TEXT NOT NULL CHECK (provider_address ~ '^[GC][A-Z2-7]{55}$'),
  budget_stroops NUMERIC(39, 0) NOT NULL CHECK (budget_stroops > 0),
  settled_amount_stroops NUMERIC(39, 0) NOT NULL DEFAULT 0 CHECK (settled_amount_stroops >= 0),
  status TEXT NOT NULL CHECK (status IN ('Created', 'Submitted', 'Accepted', 'Rejected', 'Disputed', 'Settled', 'Cancelled')),
  evidence_hash TEXT CHECK (evidence_hash IS NULL OR evidence_hash ~ '^[0-9a-f]{64}$'),
  submission_count INTEGER NOT NULL DEFAULT 0 CHECK (submission_count >= 0),
  rejection_reason TEXT,
  dispute_reason TEXT,
  dispute_resolution BOOLEAN,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_child_orders_parent ON child_orders(parent_onchain_id);
CREATE INDEX IF NOT EXISTS idx_child_orders_provider ON child_orders(provider_address);
CREATE INDEX IF NOT EXISTS idx_child_orders_status ON child_orders(status);
CREATE INDEX IF NOT EXISTS idx_child_orders_agent ON child_orders(assigned_agent_id);

CREATE TABLE IF NOT EXISTS budget_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_onchain_id BIGINT NOT NULL REFERENCES parent_orders(onchain_id) ON DELETE CASCADE,
  child_onchain_id BIGINT REFERENCES child_orders(onchain_id) ON DELETE SET NULL,
  allocation_type TEXT NOT NULL CHECK (allocation_type IN ('allocate', 'release', 'settle', 'refund')),
  amount_stroops NUMERIC(39, 0) NOT NULL CHECK (amount_stroops > 0),
  tx_hash TEXT CHECK (tx_hash IS NULL OR tx_hash ~ '^[0-9a-f]{64}$'),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_budget_allocations_parent ON budget_allocations(parent_onchain_id);

CREATE TABLE IF NOT EXISTS evidence_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  child_onchain_id BIGINT NOT NULL,
  submitted_by TEXT NOT NULL CHECK (submitted_by ~ '^[GC][A-Z2-7]{55}$'),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 200),
  description TEXT,
  original_filename TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  sha256_hash TEXT NOT NULL CHECK (sha256_hash ~ '^[0-9a-f]{64}$'),
  onchain_recorded BOOLEAN NOT NULL DEFAULT FALSE,
  onchain_tx_hash TEXT CHECK (onchain_tx_hash IS NULL OR onchain_tx_hash ~ '^[0-9a-f]{64}$'),
  review_status TEXT NOT NULL DEFAULT 'submitted' CHECK (review_status IN ('submitted', 'hash_recorded', 'under_review', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (child_onchain_id, version)
);
CREATE INDEX IF NOT EXISTS idx_evidence_child ON evidence_metadata(child_onchain_id);
CREATE INDEX IF NOT EXISTS idx_evidence_hash ON evidence_metadata(sha256_hash);

CREATE TABLE IF NOT EXISTS evidence_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_id UUID NOT NULL REFERENCES evidence_metadata(id) ON DELETE CASCADE,
  child_onchain_id BIGINT NOT NULL,
  submitter_address TEXT NOT NULL CHECK (submitter_address ~ '^[GC][A-Z2-7]{55}$'),
  stage TEXT NOT NULL CHECK (stage IN ('evidence_submitted', 'hash_recorded', 'evidence_reviewed', 'work_accepted', 'work_rejected', 'payment_settled')),
  notes TEXT,
  tx_hash TEXT CHECK (tx_hash IS NULL OR tx_hash ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_evidence_submissions_evidence ON evidence_submissions(evidence_id);
CREATE INDEX IF NOT EXISTS idx_evidence_submissions_child ON evidence_submissions(child_onchain_id);

CREATE TABLE IF NOT EXISTS disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  child_onchain_id BIGINT NOT NULL,
  parent_onchain_id BIGINT,
  raised_by TEXT NOT NULL CHECK (raised_by ~ '^[GC][A-Z2-7]{55}$'),
  rejection_reason TEXT,
  dispute_reason TEXT NOT NULL,
  resolution TEXT CHECK (resolution IS NULL OR resolution IN ('ReleasePayment', 'UpholdRejection')),
  resolved_by TEXT CHECK (resolved_by IS NULL OR resolved_by ~ '^[GC][A-Z2-7]{55}$'),
  resolution_notes TEXT,
  raise_tx_hash TEXT CHECK (raise_tx_hash IS NULL OR raise_tx_hash ~ '^[0-9a-f]{64}$'),
  resolve_tx_hash TEXT CHECK (resolve_tx_hash IS NULL OR resolve_tx_hash ~ '^[0-9a-f]{64}$'),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_disputes_child ON disputes(child_onchain_id);
CREATE INDEX IF NOT EXISTS idx_disputes_status ON disputes(status);

CREATE TABLE IF NOT EXISTS approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  child_onchain_id BIGINT NOT NULL,
  reviewer_address TEXT NOT NULL CHECK (reviewer_address ~ '^[GC][A-Z2-7]{55}$'),
  decision TEXT NOT NULL CHECK (decision IN ('accepted', 'rejected')),
  reason TEXT,
  tx_hash TEXT CHECK (tx_hash IS NULL OR tx_hash ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_approvals_child ON approvals(child_onchain_id);

CREATE TABLE IF NOT EXISTS blockchain_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tx_hash TEXT NOT NULL UNIQUE CHECK (tx_hash ~ '^[0-9a-f]{64}$'),
  network TEXT NOT NULL DEFAULT 'testnet',
  contract_id TEXT NOT NULL CHECK (contract_id ~ '^C[A-Z2-7]{55}$'),
  operation TEXT NOT NULL,
  parent_onchain_id BIGINT,
  child_onchain_id BIGINT,
  sender_address TEXT CHECK (sender_address IS NULL OR sender_address ~ '^[GC][A-Z2-7]{55}$'),
  recipient_address TEXT CHECK (recipient_address IS NULL OR recipient_address ~ '^[GC][A-Z2-7]{55}$'),
  amount_stroops NUMERIC(39, 0) CHECK (amount_stroops IS NULL OR amount_stroops >= 0),
  asset_code TEXT NOT NULL DEFAULT 'USDC',
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED', 'ERROR')),
  ledger BIGINT,
  error_message TEXT,
  explorer_url TEXT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_tx_parent ON blockchain_transactions(parent_onchain_id);
CREATE INDEX IF NOT EXISTS idx_tx_child ON blockchain_transactions(child_onchain_id);
CREATE INDEX IF NOT EXISTS idx_tx_status ON blockchain_transactions(status);
CREATE INDEX IF NOT EXISTS idx_tx_submitted ON blockchain_transactions(submitted_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address TEXT NOT NULL CHECK (wallet_address ~ '^G[A-Z2-7]{55}$'),
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical', 'success')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_wallet ON notifications(wallet_address, read_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_address TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  request_id TEXT,
  ip_address TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
