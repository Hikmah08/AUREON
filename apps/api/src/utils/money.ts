/**
 * Stellar USDC and Soroban token amounts use 7 decimal places (1 USDC = 10_000_000 stroops).
 * All arithmetic uses bigint to avoid IEEE-754 floating-point rounding errors.
 */
export const STROOPS_DECIMALS = 7;
export const STROOPS_SCALE = 10_000_000n;
/** Maximum positive value representable by a signed 128-bit Soroban token amount. */
export const MAX_STROOPS = (1n << 127n) - 1n;

export function formatStroopsToUsdc(raw: string | bigint | number): string {
  const value = typeof raw === "bigint" ? raw : BigInt(raw);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / STROOPS_SCALE;
  const frac = (abs % STROOPS_SCALE).toString().padStart(STROOPS_DECIMALS, "0");
  const trimmedFrac = frac.replace(/0+$/, "").padEnd(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${trimmedFrac}`;
}

export function parseAmountToStroops(input: string | bigint): bigint {
  if (typeof input === "bigint") {
    if (input <= 0n) {
      throw new Error("Amount must be greater than zero.");
    }
    return input;
  }

  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,7})?$/.test(trimmed)) {
    throw new Error(
      "Amount must be a positive decimal number with at most 7 decimal places.",
    );
  }

  const [wholePart = "0", fracPart = ""] = trimmed.split(".");
  const stroops =
    BigInt(wholePart) * STROOPS_SCALE +
    BigInt(fracPart.padEnd(STROOPS_DECIMALS, "0"));

  if (stroops <= 0n) {
    throw new Error("Amount must be greater than zero.");
  }
  return stroops;
}
