DROP INDEX IF EXISTS idx_evidence_metadata_task;

ALTER TABLE evidence_metadata
  DROP COLUMN IF EXISTS evidence_links,
  DROP COLUMN IF EXISTS task_id;
