ALTER TABLE blockchain_transactions
  DROP COLUMN IF EXISTS reconciliation_status,
  DROP COLUMN IF EXISTS operation_payload,
  DROP COLUMN IF EXISTS reconciliation_attempted_at,
  DROP COLUMN IF EXISTS reconciliation_error,
  DROP COLUMN IF EXISTS signed_xdr_hash,
  DROP COLUMN IF EXISTS updated_at;
