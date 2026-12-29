-- Link Evidence Engine submissions to marketplace tasks and preserve structured evidence links.
-- Additive migration: preserves existing evidence records and prior migrations.

ALTER TABLE evidence_metadata
  ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES open_tasks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS evidence_links JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence_links) = 'array');

CREATE INDEX IF NOT EXISTS idx_evidence_metadata_task
  ON evidence_metadata(task_id);
