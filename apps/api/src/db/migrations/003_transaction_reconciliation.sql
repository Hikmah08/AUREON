-- AUREON transaction reconciliation metadata
-- Preserves the distinction between submitted, pending, confirmed and reconciled.

ALTER TABLE blockchain_transactions
  ADD COLUMN IF NOT EXISTS reconciliation_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'
    CHECK (reconciliation_status IN (
      'NOT_REQUIRED',
      'PENDING_CONFIRMATION',
      'CONFIRMED_SUCCESS',
      'CONFIRMED_FAILED',
      'RECONCILIATION_REQUIRED',
      'RECONCILED'
    )),
  ADD COLUMN IF NOT EXISTS operation_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS reconciliation_attempted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reconciliation_error TEXT,
  ADD COLUMN IF NOT EXISTS signed_xdr_hash TEXT
    CHECK (signed_xdr_hash IS NULL OR signed_xdr_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_tx_reconciliation_status
  ON blockchain_transactions(reconciliation_status, submitted_at DESC);
