-- Open task marketplace for AUREON Explore Tasks.
-- Task listings are off-chain coordination metadata tied to a funded on-chain
-- Parent Order. On-chain child assignments and escrow remain authoritative in
-- the Soroban contract and require the founder's wallet signature.

CREATE TABLE IF NOT EXISTS open_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_onchain_id BIGINT NOT NULL CHECK (parent_onchain_id > 0),
  founder_address TEXT NOT NULL CHECK (founder_address ~ '^G[A-Z2-7]{55}$'),
  approver_address TEXT NOT NULL CHECK (approver_address ~ '^G[A-Z2-7]{55}$'),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 10 AND 5000),
  deliverables JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(deliverables) = 'array' AND jsonb_array_length(deliverables) > 0
  ),
  acceptance_criteria JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(acceptance_criteria) = 'array' AND jsonb_array_length(acceptance_criteria) > 0
  ),
  budget_stroops NUMERIC(39, 0) NOT NULL CHECK (budget_stroops > 0),
  payment_asset TEXT NOT NULL CHECK (payment_asset ~ '^[GC][A-Z2-7]{55}$'),
  submission_deadline TIMESTAMPTZ NOT NULL,
  review_period_hours INTEGER NOT NULL DEFAULT 120 CHECK (review_period_hours BETWEEN 1 AND 720),
  revision_allowance INTEGER NOT NULL DEFAULT 2 CHECK (revision_allowance BETWEEN 0 AND 20),
  revision_window_hours INTEGER NOT NULL DEFAULT 72 CHECK (revision_window_hours BETWEEN 1 AND 720),
  verification_category TEXT NOT NULL DEFAULT 'general' CHECK (
    verification_category IN (
      'software_development',
      'research_analysis',
      'content_writing',
      'design',
      'general'
    )
  ),
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'assigned', 'completed', 'cancelled')
  ),
  assigned_provider_address TEXT CHECK (
    assigned_provider_address IS NULL OR assigned_provider_address ~ '^G[A-Z2-7]{55}$'
  ),
  assigned_child_onchain_id BIGINT CHECK (
    assigned_child_onchain_id IS NULL OR assigned_child_onchain_id > 0
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (submission_deadline > created_at),
  CHECK (status <> 'open' OR assigned_provider_address IS NULL),
  CHECK (status NOT IN ('assigned', 'completed') OR assigned_provider_address IS NOT NULL),
  CHECK (status <> 'completed' OR assigned_child_onchain_id IS NOT NULL),
  CHECK (assigned_child_onchain_id IS NULL OR assigned_provider_address IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_open_tasks_status_deadline ON open_tasks(status, submission_deadline);
CREATE INDEX IF NOT EXISTS idx_open_tasks_status_created ON open_tasks(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_open_tasks_founder ON open_tasks(founder_address);
CREATE INDEX IF NOT EXISTS idx_open_tasks_parent ON open_tasks(parent_onchain_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_open_tasks_assigned_child
  ON open_tasks(assigned_child_onchain_id)
  WHERE assigned_child_onchain_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS open_task_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES open_tasks(id) ON DELETE CASCADE,
  provider_address TEXT NOT NULL CHECK (provider_address ~ '^G[A-Z2-7]{55}$'),
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 5 AND 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'accepted', 'rejected', 'withdrawn', 'cancelled')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (task_id, provider_address)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_open_task_applications_accepted
  ON open_task_applications(task_id)
  WHERE status = 'accepted';

CREATE INDEX IF NOT EXISTS idx_open_task_applications_task_created
  ON open_task_applications(task_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_open_task_applications_provider_created
  ON open_task_applications(provider_address, created_at DESC);

-- Marketplace tables are accessed only by the backend's privileged PostgreSQL
-- role. Enable RLS with no anon/authenticated policies and revoke Data API
-- privileges so Supabase anon/authenticated clients cannot bypass wallet auth.
ALTER TABLE open_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE open_task_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE open_tasks, open_task_applications FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE open_tasks, open_task_applications FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE open_tasks, open_task_applications FROM authenticated';
  END IF;
END;
$$;
