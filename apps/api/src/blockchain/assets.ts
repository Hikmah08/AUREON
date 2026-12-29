import { getConfig, type AppConfig } from "../config/env.js";
import { getParentAssetMetadata } from "../db/parentAssetStore.js";
import {
  ASSET_TOKEN_CONTRACT_PATTERN,
  DEFAULT_ASSET_CODE,
  assetCodeForToken,
  isAssetCode,
  tokenAddressForAsset,
  type AssetCode,
} from "../utils/assets.js";
import { ValidationError } from "../utils/errors.js";

export interface SelectedAsset {
  assetCode: AssetCode;
  assetTokenAddress: string;
}

export function resolveSelectedAsset(
  input?: {
    assetCode?: string | null | undefined;
    tokenAddress?: string | null | undefined;
  },
  config: AppConfig = getConfig(),
): SelectedAsset {
  const rawAssetCode = input?.assetCode?.trim() ?? "";
  let requestedCode: AssetCode | null = null;
  if (rawAssetCode) {
    if (!isAssetCode(rawAssetCode)) {
      throw new ValidationError("Unsupported asset. Choose USDC or XLM.");
    }
    requestedCode = rawAssetCode;
  }

  const rawToken = input?.tokenAddress?.trim() ?? "";
  let detectedCode: AssetCode | null = null;
  if (rawToken) {
    if (!ASSET_TOKEN_CONTRACT_PATTERN.test(rawToken)) {
      throw new ValidationError("Invalid asset token contract address.");
    }
    detectedCode = assetCodeForToken(
      rawToken,
      config.STELLAR_USDC_CONTRACT_ID,
      config.STELLAR_XLM_CONTRACT_ID,
    );
    if (!detectedCode) {
      throw new ValidationError(
        "Unsupported asset token contract address. Use the configured USDC or XLM SAC contract.",
      );
    }
  }

  if (requestedCode && detectedCode && requestedCode !== detectedCode) {
    throw new ValidationError(
      `Token address does not match the selected asset (${requestedCode}).`,
    );
  }

  const assetCode = requestedCode ?? detectedCode ?? DEFAULT_ASSET_CODE;
  const assetTokenAddress = tokenAddressForAsset(
    assetCode,
    config.STELLAR_USDC_CONTRACT_ID,
    config.STELLAR_XLM_CONTRACT_ID,
  );

  if (rawToken && rawToken !== assetTokenAddress) {
    throw new ValidationError(
      `Token address does not match the selected asset (${assetCode}).`,
    );
  }

  return { assetCode, assetTokenAddress };
}

export function resolveEffectiveParentAsset(
  parentTokenAddress: string | null | undefined,
  metadata: {
    assetCode: AssetCode | string;
    assetTokenAddress: string;
  } | null | undefined,
  config: AppConfig = getConfig(),
): SelectedAsset {
  if (parentTokenAddress) {
    const identified = assetCodeForToken(
      parentTokenAddress,
      config.STELLAR_USDC_CONTRACT_ID,
      config.STELLAR_XLM_CONTRACT_ID,
    );
    if (identified) {
      return { assetCode: identified, assetTokenAddress: parentTokenAddress };
    }
    if (metadata && metadata.assetTokenAddress === parentTokenAddress && isAssetCode(metadata.assetCode)) {
      return {
        assetCode: metadata.assetCode,
        assetTokenAddress: parentTokenAddress,
      };
    }
    return { assetCode: DEFAULT_ASSET_CODE, assetTokenAddress: parentTokenAddress };
  }

  if (metadata && isAssetCode(metadata.assetCode)) {
    return {
      assetCode: metadata.assetCode,
      assetTokenAddress: tokenAddressForAsset(
        metadata.assetCode,
        config.STELLAR_USDC_CONTRACT_ID,
        config.STELLAR_XLM_CONTRACT_ID,
      ),
    };
  }

  return {
    assetCode: DEFAULT_ASSET_CODE,
    assetTokenAddress: config.STELLAR_USDC_CONTRACT_ID,
  };
}

export function assertFundingAssetMatches(
  parentAsset: SelectedAsset,
  requested: {
    assetCode?: string | null | undefined;
    tokenAddress?: string | null | undefined;
  },
): void {
  const rawAssetCode = requested.assetCode?.trim() ?? "";
  if (rawAssetCode) {
    if (!isAssetCode(rawAssetCode)) {
      throw new ValidationError("Unsupported asset. Choose USDC or XLM.");
    }
    if (rawAssetCode !== parentAsset.assetCode) {
      throw new ValidationError(
        `Funding asset ${rawAssetCode} does not match the Parent Order selected asset (${parentAsset.assetCode}).`,
      );
    }
  }

  const rawToken = requested.tokenAddress?.trim() ?? "";
  if (rawToken && rawToken !== parentAsset.assetTokenAddress) {
    throw new ValidationError(
      `Token address does not match the Parent Order selected asset (${parentAsset.assetCode}).`,
    );
  }
}

export function resolveFundingToken(
  parentAsset: SelectedAsset,
  requested: {
    assetCode?: string | null | undefined;
    tokenAddress?: string | null | undefined;
  },
): string {
  assertFundingAssetMatches(parentAsset, requested);
  return parentAsset.assetTokenAddress;
}

export async function resolveAgreementPaymentAsset(
  parentOnchainId: number,
  explicitPaymentAsset?: string | null | undefined,
  config: AppConfig = getConfig(),
  options?: {
    parentAsset?: SelectedAsset | null | undefined;
    explicitAssetCode?: string | null | undefined;
  },
): Promise<string> {
  const parentAsset =
    options?.parentAsset ??
    resolveEffectiveParentAsset(
      null,
      await getParentAssetMetadata(parentOnchainId),
      config,
    );

  const rawAssetCode = options?.explicitAssetCode?.trim() ?? "";
  if (rawAssetCode) {
    if (!isAssetCode(rawAssetCode)) {
      throw new ValidationError("Unsupported asset. Choose USDC or XLM.");
    }
    if (rawAssetCode !== parentAsset.assetCode) {
      throw new ValidationError(
        `Selected asset ${rawAssetCode} does not match the Parent Order selected asset (${parentAsset.assetCode}).`,
      );
    }
  }

  const rawToken = explicitPaymentAsset?.trim() ?? "";
  if (rawToken) {
    if (!ASSET_TOKEN_CONTRACT_PATTERN.test(rawToken)) {
      throw new ValidationError("Invalid payment asset contract address.");
    }
    const explicitCode = assetCodeForToken(
      rawToken,
      config.STELLAR_USDC_CONTRACT_ID,
      config.STELLAR_XLM_CONTRACT_ID,
    );
    if (!explicitCode) {
      throw new ValidationError(
        "Unsupported payment asset contract address. Use the configured USDC or XLM SAC contract.",
      );
    }
    if (explicitCode !== parentAsset.assetCode) {
      throw new ValidationError(
        `Payment asset ${explicitCode} does not match the Parent Order selected asset (${parentAsset.assetCode}).`,
      );
    }
    if (rawToken !== parentAsset.assetTokenAddress) {
      throw new ValidationError(
        `Payment asset token address does not match the Parent Order selected asset (${parentAsset.assetCode}).`,
      );
    }
  }

  return parentAsset.assetTokenAddress;
}

export function parseCreatedParentId(returnValue: unknown): number | null {
  let raw: string;
  if (typeof returnValue === "bigint") {
    raw = returnValue.toString();
  } else if (typeof returnValue === "number") {
    if (!Number.isSafeInteger(returnValue) || returnValue <= 0) return null;
    return returnValue;
  } else if (typeof returnValue === "string") {
    raw = returnValue.trim();
  } else {
    return null;
  }
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}
