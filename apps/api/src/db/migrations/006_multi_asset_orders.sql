-- Multi-asset Parent Order metadata (USDC / native XLM SAC) and task asset propagation.
-- Additive migration: preserves existing USDC Parent Orders and migrations 001-005.

CREATE TABLE IF NOT EXISTS parent_order_assets (
  parent_onchain_id BIGINT PRIMARY KEY CHECK (parent_onchain_id > 0),
  asset_code TEXT NOT NULL CHECK (asset_code IN ('USDC', 'XLM')),
  asset_token_address TEXT NOT NULL CHECK (asset_token_address ~ '^C[A-Z2-7]{55}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_parent_order_assets_token
  ON parent_order_assets (asset_token_address);

-- Track the selected asset on the indexed Parent Order mirror as well.
ALTER TABLE parent_orders
  ADD COLUMN IF NOT EXISTS asset_code TEXT NOT NULL DEFAULT 'USDC'
    CHECK (asset_code IN ('USDC', 'XLM')),
  ADD COLUMN IF NOT EXISTS asset_token_address TEXT NOT NULL
    DEFAULT 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
    CHECK (asset_token_address ~ '^C[A-Z2-7]{55}$');

UPDATE parent_orders
SET asset_code = 'XLM',
    asset_token_address = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC'
WHERE token_address = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

UPDATE parent_orders
SET asset_code = 'USDC',
    asset_token_address = token_address
WHERE token_address IS NOT NULL
  AND token_address ~ '^C[A-Z2-7]{55}$'
  AND token_address <> 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

-- Existing funded Parent Orders only ever used USDC. Backfill their metadata from
-- the authoritative on-chain token address; unfunded legacy orders default to USDC.
INSERT INTO parent_order_assets (parent_onchain_id, asset_code, asset_token_address)
SELECT onchain_id,
       CASE
         WHEN token_address = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC' THEN 'XLM'
         ELSE 'USDC'
       END,
       token_address
FROM parent_orders
WHERE token_address IS NOT NULL
  AND token_address ~ '^C[A-Z2-7]{55}$'
ON CONFLICT (parent_onchain_id) DO NOTHING;

ALTER TABLE parent_order_assets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE parent_order_assets FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE parent_order_assets FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE parent_order_assets FROM authenticated';
  END IF;
END
$$;

-- Track the asset selected for each marketplace task. All pre-existing tasks are USDC.
ALTER TABLE open_tasks
  ADD COLUMN IF NOT EXISTS asset_code TEXT NOT NULL DEFAULT 'USDC'
  CHECK (asset_code IN ('USDC', 'XLM'));
