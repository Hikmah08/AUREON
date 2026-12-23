export const CONTRACT_ERROR_MAP: Record<
  number,
  { name: string; message: string; statusCode: number }
> = {
  1: {
    name: "ParentNotFound",
    message: "Parent order was not found on-chain.",
    statusCode: 404,
  },
  2: {
    name: "ChildNotFound",
    message: "Child order was not found on-chain.",
    statusCode: 404,
  },
  3: {
    name: "InvalidAmount",
    message: "Amount must be positive and match the required order budget.",
    statusCode: 400,
  },
  4: {
    name: "ParentNotActive",
    message: "Parent order is not active.",
    statusCode: 409,
  },
  5: {
    name: "ParentNotFunded",
    message: "Parent escrow funding state does not allow this operation.",
    statusCode: 409,
  },
  6: {
    name: "BudgetExceeded",
    message: "Child budget allocation exceeds the remaining parent budget.",
    statusCode: 400,
  },
  7: {
    name: "InvalidChildState",
    message: "Child order status does not allow this operation.",
    statusCode: 409,
  },
  8: {
    name: "InvalidEvidence",
    message: "Evidence hash cannot be empty or all zeroes.",
    statusCode: 400,
  },
  9: {
    name: "InvalidRejectionReason",
    message: "Rejection reason must not be empty.",
    statusCode: 400,
  },
  10: {
    name: "CounterOverflow",
    message: "Contract counter overflow.",
    statusCode: 500,
  },
  11: {
    name: "OpenChildrenRemain",
    message: "All child obligations must be resolved before this operation.",
    statusCode: 409,
  },
  12: {
    name: "FundsNotFullyAccounted",
    message: "Settled plus refunded amounts must equal funded escrow before closing.",
    statusCode: 409,
  },
  13: {
    name: "NothingToRefund",
    message: "No remaining escrow balance is available to refund.",
    statusCode: 409,
  },
  14: {
    name: "InvalidDisputeReason",
    message: "Dispute reason must not be empty.",
    statusCode: 400,
  },
  15: {
    name: "DisputeAlreadyResolved",
    message: "This dispute has already been resolved.",
    statusCode: 409,
  },
  16: {
    name: "InsufficientEscrow",
    message:
      "This parent order does not have enough remaining escrow. Refunded orders cannot fund new child work.",
    statusCode: 409,
  },
};

export class AppError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    statusCode = 500,
    details?: unknown,
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super("VALIDATION_ERROR", message, 400, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required.") {
    super("UNAUTHORIZED", message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You are not authorized to perform this action.") {
    super("FORBIDDEN", message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found.") {
    super("NOT_FOUND", message, 404);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super("CONFLICT", message, 409, details);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message: string, code = "SERVICE_UNAVAILABLE", details?: unknown) {
    super(code, message, 503, details);
  }
}

export class ContractCallError extends AppError {
  readonly contractErrorCode?: number;

  constructor(
    message: string,
    options?: {
      code?: string;
      statusCode?: number;
      contractErrorCode?: number;
      details?: unknown;
    },
  ) {
    super(
      options?.code ?? "CONTRACT_ERROR",
      message,
      options?.statusCode ?? 502,
      options?.details,
    );
    if (options?.contractErrorCode !== undefined) {
      this.contractErrorCode = options.contractErrorCode;
    }
  }
}

/**
 * Detects PostgreSQL connection-level failures (SQLSTATE class 08, pool timeouts,
 * terminated connections) so routes can return a consistent 503 instead of a
 * generic 500 while still propagating real SQL/constraint errors.
 */
export function isDatabaseConnectionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (typeof candidate.code === "string") {
    if (candidate.code.startsWith("08")) return true;
    if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT"].includes(candidate.code)) {
      return true;
    }
  }
  const message =
    typeof candidate.message === "string"
      ? candidate.message
      : error instanceof Error
        ? error.message
        : "";
  return /Connection terminated|connection timeout|ECONNRESET|ECONNREFUSED|timeout exceeded when trying to connect/i.test(
    message,
  );
}

export function extractContractErrorCode(error: unknown): number | null {

  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";

  const match = message.match(/Error\(Contract,\s*#(\d+)\)/);
  if (match?.[1]) {
    return Number(match[1]);
  }

  const altMatch = message.match(/ContractError\s*\(?\s*#?(\d+)\s*\)?/i);
  if (altMatch?.[1]) {
    return Number(altMatch[1]);
  }

  return null;
}

export function mapStellarError(error: unknown, fallbackMessage: string): AppError {
  if (error instanceof AppError) {
    return error;
  }

  const contractCode = extractContractErrorCode(error);
  if (contractCode !== null) {
    const mapped = CONTRACT_ERROR_MAP[contractCode];
    if (mapped) {
      return new ContractCallError(mapped.message, {
        code: `CONTRACT_${mapped.name.toUpperCase()}`,
        statusCode: mapped.statusCode,
        contractErrorCode: contractCode,
      });
    }

    return new ContractCallError(`Contract rejected call with error #${contractCode}.`, {
      code: "CONTRACT_REVERT",
      statusCode: 400,
      contractErrorCode: contractCode,
    });
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  if (/timeout|timed out|aborted/i.test(rawMessage)) {
    return new ServiceUnavailableError(
      "Stellar RPC request timed out.",
      "STELLAR_RPC_TIMEOUT",
    );
  }

  if (/auth|InvalidAction|missing signature/i.test(rawMessage)) {
    return new ForbiddenError(
      "Transaction authorization failed: the required account signature is missing or invalid.",
    );
  }

  if (/account not found|cannot find account/i.test(rawMessage)) {
    return new NotFoundError(
      "Stellar account was not found on the selected network. Ensure it is funded.",
    );
  }

  return new ContractCallError(fallbackMessage, {
    code: "STELLAR_RPC_ERROR",
    statusCode: 502,
    details: { reason: rawMessage },
  });
}
