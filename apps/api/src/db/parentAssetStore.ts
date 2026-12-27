import { dbQuery } from "./pool.js";
import { canUsePostgres } from "./workflowStore.js";
import {
  ASSET_TOKEN_CONTRACT_PATTERN,
  isAssetCode,
  type AssetCode,
} from "../utils/assets.js";

export interface ParentAssetMetadata {
  parentOnchainId: number;
  assetCode: AssetCode;
  assetTokenAddress: string;
}

interface ParentAssetRow {
  parent_onchain_id: string | number;
  asset_code: string;
  asset_token_address: string;
}

const memoryAssets = new Map<number, ParentAssetMetadata>();

export function resetParentAssetMemoryStore(): void {
  memoryAssets.clear();
}

function mapParentAssetRow(row: ParentAssetRow): ParentAssetMetadata {
  if (!isAssetCode(row.asset_code)) {
    throw new Error(`Unsupported persisted Parent Order asset code: ${row.asset_code}`);
  }
  return {
    parentOnchainId: Number(row.parent_onchain_id),
    assetCode: row.asset_code,
    assetTokenAddress: String(row.asset_token_address),
  };
}

function validateMetadata(input: ParentAssetMetadata): ParentAssetMetadata {
  if (!Number.isSafeInteger(input.parentOnchainId) || input.parentOnchainId <= 0) {
    throw new Error("Parent asset metadata requires a positive on-chain parent ID.");
  }
  if (!isAssetCode(input.assetCode)) {
    throw new Error("Unsupported Parent Order asset code.");
  }
  if (!ASSET_TOKEN_CONTRACT_PATTERN.test(input.assetTokenAddress)) {
    throw new Error("Invalid Parent Order asset token contract address.");
  }
  return {
    parentOnchainId: input.parentOnchainId,
    assetCode: input.assetCode,
    assetTokenAddress: input.assetTokenAddress,
  };
}

export async function saveParentAssetMetadata(
  input: ParentAssetMetadata,
): Promise<void> {
  const metadata = validateMetadata(input);
  if (await canUsePostgres()) {
    await dbQuery(
      `INSERT INTO parent_order_assets
         (parent_onchain_id, asset_code, asset_token_address, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (parent_onchain_id) DO UPDATE SET
         asset_code = EXCLUDED.asset_code,
         asset_token_address = EXCLUDED.asset_token_address,
         updated_at = NOW()`,
      [metadata.parentOnchainId, metadata.assetCode, metadata.assetTokenAddress],
    );
    return;
  }
  memoryAssets.set(metadata.parentOnchainId, metadata);
}

export async function getParentAssetMetadata(
  parentOnchainId: number,
): Promise<ParentAssetMetadata | null> {
  if (await canUsePostgres()) {
    const res = await dbQuery<ParentAssetRow>(
      `SELECT parent_onchain_id, asset_code, asset_token_address
       FROM parent_order_assets
       WHERE parent_onchain_id = $1`,
      [parentOnchainId],
    );
    return res.rows[0] ? mapParentAssetRow(res.rows[0]) : null;
  }
  return memoryAssets.get(parentOnchainId) ?? null;
}

export async function getParentAssetMetadataMany(
  parentOnchainIds: number[],
): Promise<Map<number, ParentAssetMetadata>> {
  const uniqueIds = Array.from(new Set(parentOnchainIds));
  const result = new Map<number, ParentAssetMetadata>();
  if (uniqueIds.length === 0) return result;

  if (await canUsePostgres()) {
    const res = await dbQuery<ParentAssetRow>(
      `SELECT parent_onchain_id, asset_code, asset_token_address
       FROM parent_order_assets
       WHERE parent_onchain_id = ANY($1::bigint[])`,
      [uniqueIds],
    );
    for (const row of res.rows) {
      const metadata = mapParentAssetRow(row);
      result.set(metadata.parentOnchainId, metadata);
    }
    return result;
  }

  for (const id of uniqueIds) {
    const metadata = memoryAssets.get(id);
    if (metadata) result.set(id, metadata);
  }
  return result;
}
