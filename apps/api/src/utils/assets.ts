/**
 * Verified Stellar Testnet token contracts.
 * Native XLM is represented by its Stellar Asset Contract (SAC) address.
 */
export const DEFAULT_USDC_CONTRACT_ID =
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const DEFAULT_XLM_CONTRACT_ID =
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

export const ASSET_CODES = ["USDC", "XLM"] as const;
export type AssetCode = (typeof ASSET_CODES)[number];

export const DEFAULT_ASSET_CODE: AssetCode = "USDC";
export const ASSET_TOKEN_CONTRACT_PATTERN = /^C[A-Z2-7]{55}$/;

export function isAssetCode(value: unknown): value is AssetCode {
  return typeof value === "string" && (ASSET_CODES as readonly string[]).includes(value);
}

export function tokenAddressForAsset(
  assetCode: AssetCode,
  usdcContractId: string,
  xlmContractId: string,
): string {
  return assetCode === "XLM" ? xlmContractId : usdcContractId;
}

export function assetCodeForToken(
  tokenAddress: string,
  usdcContractId: string,
  xlmContractId: string,
): AssetCode | null {
  if (tokenAddress === usdcContractId) return "USDC";
  if (tokenAddress === xlmContractId) return "XLM";
  return null;
}

export function assetTicker(assetCode: AssetCode): AssetCode {
  return assetCode;
}
