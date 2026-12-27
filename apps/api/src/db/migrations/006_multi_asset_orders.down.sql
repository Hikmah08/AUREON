ALTER TABLE open_tasks DROP COLUMN IF EXISTS asset_code;

ALTER TABLE parent_orders
  DROP COLUMN IF EXISTS asset_code,
  DROP COLUMN IF EXISTS asset_token_address;

DROP TABLE IF EXISTS parent_order_assets;
