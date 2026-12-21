import {
  Address,
  BASE_FEE,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { getConfig } from "../config/env.js";
import {
  ContractCallError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
  mapStellarError,
} from "../utils/errors.js";
import { formatStroopsToUsdc } from "../utils/money.js";
import {
  normalizeChildOrder,
  normalizeParentOrder,
  serializeScValue,
} from "./serializers.js";
import type {
  ChildOrder,
  ContractCounters,
  DisputeResolution,
  OverviewMetrics,
  ParentOrder,
  PreparedTransaction,
  SubmittedTransactionResult,
} from "./types.js";

const DEFAULT_PREPARE_EXPIRY_SECONDS = 300;

let rpcServerInstance: rpc.Server | null = null;

export function getRpcServer(): rpc.Server {
  if (!rpcServerInstance) {
    const config = getConfig();
    rpcServerInstance = new rpc.Server(config.STELLAR_RPC_URL, {
      timeout: config.STELLAR_RPC_TIMEOUT_MS,
      allowHttp: config.allowHttpRpc,
    });
  }
  return rpcServerInstance;
}

export function resetRpcServer(): void {
  rpcServerInstance = null;
}

export function getContractExplorerUrl(contractId?: string): string {
  const config = getConfig();
  return `${config.STELLAR_EXPLORER_URL}/contract/${contractId ?? config.STELLAR_CONTRACT_ID}`;
}

export function getTxExplorerUrl(hash: string): string {
  const config = getConfig();
  return `${config.STELLAR_EXPLORER_URL}/tx/${hash}`;
}

export function getAccountExplorerUrl(address: string): string {
  const config = getConfig();
  return `${config.STELLAR_EXPLORER_URL}/account/${address}`;
}

export async function getStellarHealth() {
  const config = getConfig();
  const server = getRpcServer();
  const startedAt = Date.now();
  try {
    const health = await server.getHealth();
    return {
      connected: true,
      network: config.STELLAR_NETWORK,
      rpcUrl: config.STELLAR_RPC_URL,
      contractId: config.STELLAR_CONTRACT_ID,
      usdcContractId: config.STELLAR_USDC_CONTRACT_ID,
      latencyMs: Date.now() - startedAt,
      rpc: health,
    };
  } catch (error) {
    throw mapStellarError(error, "Unable to connect to Stellar RPC.");
  }
}

/**
 * Reads `ParentCounter` and `ChildCounter` directly from Soroban contract instance storage.
 * Read-only, zero transaction fees, does not modify the deployed contract.
 */
export async function getContractCounters(): Promise<ContractCounters> {
  const config = getConfig();
  const server = getRpcServer();

  try {
    const instance = await server.getContractInstance(config.STELLAR_CONTRACT_ID);
    const entries = instance.storage ?? [];

    let nextParentId = 1;
    let nextChildId = 1;

    for (const entry of entries) {
      const key = scValToNative(entry.key);
      const val = scValToNative(entry.val);
      const keyTag = Array.isArray(key) ? String(key[0]) : String(key);

      if (keyTag === "ParentCounter") {
        nextParentId = Number(val);
      } else if (keyTag === "ChildCounter") {
        nextChildId = Number(val);
      }
    }

    return {
      nextParentId,
      nextChildId,
      totalParentsCreated: Math.max(0, nextParentId - 1),
      totalChildrenCreated: Math.max(0, nextChildId - 1),
    };
  } catch (error) {
    throw mapStellarError(error, "Unable to read contract instance storage counters.");
  }
}

/**
 * Calls read-only `get_parent(parent_id)` on the deployed AUREON Soroban contract
 * using `@stellar/stellar-sdk` v17 `rpc.Server.queryContract` (with RustResult & enum unwrapping).
 */
export async function getParent(parentId: number): Promise<ParentOrder> {
  const config = getConfig();
  const server = getRpcServer();

  try {
    const response = await server.queryContract(
      config.STELLAR_CONTRACT_ID,
      "get_parent",
      { parent_id: BigInt(parentId) },
      config.STELLAR_NETWORK_PASSPHRASE,
    );

    return normalizeParentOrder(
      parentId,
      response.result,
      config.STELLAR_EXPLORER_URL,
      config.STELLAR_CONTRACT_ID,
    );
  } catch (error) {
    throw mapStellarError(
      error,
      `Unable to retrieve parent order #${parentId} from Stellar.`,
    );
  }
}

/**
 * Calls read-only `get_child(child_id)` on the deployed AUREON Soroban contract.
 */
export async function getChild(childId: number): Promise<ChildOrder> {
  const config = getConfig();
  const server = getRpcServer();

  try {
    const response = await server.queryContract(
      config.STELLAR_CONTRACT_ID,
      "get_child",
      { child_id: BigInt(childId) },
      config.STELLAR_NETWORK_PASSPHRASE,
    );

    return normalizeChildOrder(
      childId,
      response.result,
      config.STELLAR_EXPLORER_URL,
      config.STELLAR_CONTRACT_ID,
    );
  } catch (error) {
    throw mapStellarError(
      error,
      `Unable to retrieve child order #${childId} from Stellar.`,
    );
  }
}

/**
 * Enumerates all existing on-chain parent orders using instance storage `ParentCounter`.
 */
export async function listParents(): Promise<ParentOrder[]> {
  const counters = await getContractCounters();
  if (counters.totalParentsCreated === 0) {
    return [];
  }

  const ids = Array.from(
    { length: counters.totalParentsCreated },
    (_, index) => index + 1,
  );

  const settled = await Promise.allSettled(ids.map((id) => getParent(id)));
  const parents: ParentOrder[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") {
      parents.push(result.value);
    } else if (!(result.reason instanceof ContractCallError && result.reason.statusCode === 404)) {
      throw result.reason;
    }
  }

  return parents.sort((a, b) => b.id - a.id);
}

/**
 * Enumerates all existing on-chain child orders using instance storage `ChildCounter`.
 */
export async function listChildren(): Promise<ChildOrder[]> {
  const counters = await getContractCounters();
  if (counters.totalChildrenCreated === 0) {
    return [];
  }

  const ids = Array.from(
    { length: counters.totalChildrenCreated },
    (_, index) => index + 1,
  );

  const settled = await Promise.allSettled(ids.map((id) => getChild(id)));
  const children: ChildOrder[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") {
      children.push(result.value);
    } else if (!(result.reason instanceof ContractCallError && result.reason.statusCode === 404)) {
      throw result.reason;
    }
  }

  return children.sort((a, b) => b.id - a.id);
}

export async function getParentWithChildren(parentId: number): Promise<{
  parent: ParentOrder;
  children: ChildOrder[];
}> {
  const [parent, allChildren] = await Promise.all([
    getParent(parentId),
    listChildren(),
  ]);

  const children = allChildren
    .filter((child) => child.parent_id === parentId)
    .sort((a, b) => a.id - b.id);

  return { parent, children };
}

export async function getOverview(): Promise<OverviewMetrics> {
  const config = getConfig();
  const [health, parents, children] = await Promise.all([
    getStellarHealth(),
    listParents(),
    listChildren(),
  ]);

  let totalBudget = 0n;
  let totalFunded = 0n;
  let totalAllocated = 0n;
  let totalSettled = 0n;
  let totalRefunded = 0n;
  let totalEscrowRemaining = 0n;

  for (const parent of parents) {
    totalBudget += BigInt(parent.total_budget);
    totalFunded += BigInt(parent.funded_amount);
    totalAllocated += BigInt(parent.allocated_budget);
    totalSettled += BigInt(parent.settled_amount);
    totalRefunded += BigInt(parent.refunded_amount);
    totalEscrowRemaining += BigInt(parent.remaining_escrow);
  }

  const activeParentCount = parents.filter((p) => p.status === "Active").length;
  const closedParentCount = parents.filter((p) => p.status === "Closed").length;
  const settledChildCount = children.filter((c) => c.status === "Settled").length;
  const cancelledChildCount = children.filter((c) => c.status === "Cancelled").length;
  const disputedChildCount = children.filter((c) => c.status === "Disputed").length;
  const rejectedChildCount = children.filter((c) => c.status === "Rejected").length;
  const activeChildCount = children.filter(
    (c) => !["Settled", "Cancelled"].includes(c.status),
  ).length;

  const disputesRequiringAttention = children.filter(
    (c) => c.status === "Disputed" || c.status === "Rejected",
  );

  return {
    contractId: config.STELLAR_CONTRACT_ID,
    network: config.STELLAR_NETWORK,
    latestLedger: health.rpc.latestLedger,
    parentCount: parents.length,
    activeParentCount,
    closedParentCount,
    childCount: children.length,
    activeChildCount,
    settledChildCount,
    cancelledChildCount,
    disputedChildCount,
    rejectedChildCount,
    totalBudgetStroops: totalBudget.toString(),
    totalFundedStroops: totalFunded.toString(),
    totalAllocatedStroops: totalAllocated.toString(),
    totalSettledStroops: totalSettled.toString(),
    totalRefundedStroops: totalRefunded.toString(),
    totalEscrowRemainingStroops: totalEscrowRemaining.toString(),
    totalBudgetUsdc: formatStroopsToUsdc(totalBudget),
    totalFundedUsdc: formatStroopsToUsdc(totalFunded),
    totalAllocatedUsdc: formatStroopsToUsdc(totalAllocated),
    totalSettledUsdc: formatStroopsToUsdc(totalSettled),
    totalRefundedUsdc: formatStroopsToUsdc(totalRefunded),
    totalEscrowRemainingUsdc: formatStroopsToUsdc(totalEscrowRemaining),
    disputesRequiringAttention,
    recentParents: parents.slice(0, 10),
    recentChildren: children.slice(0, 10),
    syncedAt: new Date().toISOString(),
  };
}

export async function getTokenBalance(
  accountAddress: string,
  tokenAddress?: string,
): Promise<{ tokenAddress: string; accountAddress: string; balanceStroops: string; balanceUsdc: string }> {
  const config = getConfig();
  const server = getRpcServer();
  const targetToken = tokenAddress ?? config.STELLAR_USDC_CONTRACT_ID;

  try {
    const { result } = await server.queryContract(
      targetToken,
      "balance",
      { id: accountAddress },
      config.STELLAR_NETWORK_PASSPHRASE,
    );
    const rawBalance = BigInt(result as bigint | string | number);
    return {
      tokenAddress: targetToken,
      accountAddress,
      balanceStroops: rawBalance.toString(),
      balanceUsdc: formatStroopsToUsdc(rawBalance),
    };
  } catch (error) {
    throw mapStellarError(error, "Unable to read token balance from Stellar.");
  }
}

/**
 * Builds, simulates, and assembles an UNSIGNED Soroban transaction XDR.
 * The caller MUST sign this XDR with an authorized wallet (e.g. Freighter).
 * The backend never holds or uses unrestricted signing keys.
 */
async function prepareContractTransaction(params: {
  operation: string;
  sourceAccount: string;
  requiredSigner: string;
  requiredRole: "owner" | "approver" | "provider" | "any";
  args: xdr.ScVal[];
}): Promise<PreparedTransaction> {
  const config = getConfig();
  const server = getRpcServer();

  try {
    const account = await server.getAccount(params.sourceAccount);
    const contract = new Contract(config.STELLAR_CONTRACT_ID);

    const builtTx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: config.STELLAR_NETWORK_PASSPHRASE,
    })
      .addOperation(contract.call(params.operation, ...params.args))
      .setTimeout(DEFAULT_PREPARE_EXPIRY_SECONDS)
      .build();

    const simulation = await server.simulateTransaction(builtTx);
    if (rpc.Api.isSimulationError(simulation)) {
      throw mapStellarError(
        new Error(simulation.error),
        `Simulation failed for ${params.operation}.`,
      );
    }

    const assembledTx = rpc.assembleTransaction(builtTx, simulation).build();

    let simulationResult: unknown = undefined;
    if (rpc.Api.isSimulationSuccess(simulation) && simulation.result?.retval) {
      try {
        simulationResult = serializeScValue(scValToNative(simulation.result.retval));
      } catch {
        simulationResult = undefined;
      }
    }

    return {
      operation: params.operation,
      contractId: config.STELLAR_CONTRACT_ID,
      network: config.STELLAR_NETWORK,
      networkPassphrase: config.STELLAR_NETWORK_PASSPHRASE,
      sourceAccount: params.sourceAccount,
      requiredSigner: params.requiredSigner,
      requiredRole: params.requiredRole,
      xdr: assembledTx.toXDR(),
      estimatedFeeStroops: assembledTx.fee,
      simulationResult,
      latestLedger: simulation.latestLedger,
      expiresInSeconds: DEFAULT_PREPARE_EXPIRY_SECONDS,
    };
  } catch (error) {
    throw mapStellarError(
      error,
      `Failed to prepare ${params.operation} transaction.`,
    );
  }
}

function assertExpectedSigner(
  actual: string,
  expected: string,
  role: string,
) {
  if (actual !== expected) {
    throw new ForbiddenError(
      `Connected wallet (${actual}) is not the authorized ${role} (${expected}).`,
    );
  }
}

export async function buildCreateParentTx(input: {
  owner: string;
  approver: string;
  totalBudgetStroops: bigint;
}): Promise<PreparedTransaction> {
  return prepareContractTransaction({
    operation: "create_parent",
    sourceAccount: input.owner,
    requiredSigner: input.owner,
    requiredRole: "owner",
    args: [
      Address.fromString(input.owner).toScVal(),
      Address.fromString(input.approver).toScVal(),
      nativeToScVal(input.totalBudgetStroops, { type: "i128" }),
    ],
  });
}

export async function buildCreateChildTx(input: {
  parentId: number;
  sourceAccount: string;
  provider: string;
  budgetStroops: bigint;
}): Promise<PreparedTransaction> {
  const parent = await getParent(input.parentId);
  assertExpectedSigner(input.sourceAccount, parent.owner, "parent owner");

  return prepareContractTransaction({
    operation: "create_child",
    sourceAccount: input.sourceAccount,
    requiredSigner: parent.owner,
    requiredRole: "owner",
    args: [
      nativeToScVal(BigInt(input.parentId), { type: "u64" }),
      Address.fromString(input.provider).toScVal(),
      nativeToScVal(input.budgetStroops, { type: "i128" }),
    ],
  });
}

export async function buildFundParentTx(input: {
  parentId: number;
  sourceAccount: string;
  tokenAddress?: string;
  amountStroops?: bigint;
}): Promise<PreparedTransaction> {
  const config = getConfig();
  const parent = await getParent(input.parentId);
  assertExpectedSigner(input.sourceAccount, parent.owner, "parent owner");

  const token = input.tokenAddress ?? config.STELLAR_USDC_CONTRACT_ID;
  const amount = input.amountStroops ?? BigInt(parent.total_budget);

  return prepareContractTransaction({
    operation: "fund_parent",
    sourceAccount: input.sourceAccount,
    requiredSigner: parent.owner,
    requiredRole: "owner",
    args: [
      nativeToScVal(BigInt(input.parentId), { type: "u64" }),
      Address.fromString(token).toScVal(),
      nativeToScVal(amount, { type: "i128" }),
    ],
  });
}

export async function buildSubmitWorkTx(input: {
  childId: number;
  sourceAccount: string;
  evidenceHashHex: string;
}): Promise<PreparedTransaction> {
  const child = await getChild(input.childId);
  assertExpectedSigner(input.sourceAccount, child.provider, "child provider");

  const hashBytes = Buffer.from(input.evidenceHashHex, "hex");
  if (hashBytes.length !== 32) {
    throw new ValidationError("Evidence hash must be exactly 32 bytes (64 hex chars).");
  }

  return prepareContractTransaction({
    operation: "submit_work",
    sourceAccount: input.sourceAccount,
    requiredSigner: child.provider,
    requiredRole: "provider",
    args: [
      nativeToScVal(BigInt(input.childId), { type: "u64" }),
      xdr.ScVal.scvBytes(hashBytes),
    ],
  });
}

export async function buildAcceptWorkTx(input: {
  childId: number;
  sourceAccount: string;
}): Promise<PreparedTransaction> {
  const child = await getChild(input.childId);
  const parent = await getParent(child.parent_id);
  assertExpectedSigner(input.sourceAccount, parent.approver, "parent approver");

  return prepareContractTransaction({
    operation: "accept_work",
    sourceAccount: input.sourceAccount,
    requiredSigner: parent.approver,
    requiredRole: "approver",
    args: [nativeToScVal(BigInt(input.childId), { type: "u64" })],
  });
}

export async function buildRejectWorkTx(input: {
  childId: number;
  sourceAccount: string;
  reason: string;
}): Promise<PreparedTransaction> {
  const child = await getChild(input.childId);
  const parent = await getParent(child.parent_id);
  assertExpectedSigner(input.sourceAccount, parent.approver, "parent approver");

  return prepareContractTransaction({
    operation: "reject_work",
    sourceAccount: input.sourceAccount,
    requiredSigner: parent.approver,
    requiredRole: "approver",
    args: [
      nativeToScVal(BigInt(input.childId), { type: "u64" }),
      xdr.ScVal.scvString(input.reason),
    ],
  });
}

export async function buildRaiseDisputeTx(input: {
  childId: number;
  sourceAccount: string;
  reason: string;
}): Promise<PreparedTransaction> {
  const child = await getChild(input.childId);
  assertExpectedSigner(input.sourceAccount, child.provider, "child provider");

  return prepareContractTransaction({
    operation: "raise_dispute",
    sourceAccount: input.sourceAccount,
    requiredSigner: child.provider,
    requiredRole: "provider",
    args: [
      nativeToScVal(BigInt(input.childId), { type: "u64" }),
      xdr.ScVal.scvString(input.reason),
    ],
  });
}

export async function buildResolveDisputeTx(input: {
  childId: number;
  sourceAccount: string;
  resolution: DisputeResolution;
}): Promise<PreparedTransaction> {
  const child = await getChild(input.childId);
  const parent = await getParent(child.parent_id);
  assertExpectedSigner(input.sourceAccount, parent.owner, "parent owner");

  // Soroban unit enum representation is a 1-element ScVec with ScSymbol variant name
  const resolutionScVal = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol(input.resolution),
  ]);

  return prepareContractTransaction({
    operation: "resolve_dispute",
    sourceAccount: input.sourceAccount,
    requiredSigner: parent.owner,
    requiredRole: "owner",
    args: [
      nativeToScVal(BigInt(input.childId), { type: "u64" }),
      resolutionScVal,
    ],
  });
}

export async function buildSettleChildTx(input: {
  childId: number;
  sourceAccount: string;
}): Promise<PreparedTransaction> {
  // Permissionless settlement after acceptance; funds only transfer to child.provider.
  return prepareContractTransaction({
    operation: "settle_child",
    sourceAccount: input.sourceAccount,
    requiredSigner: input.sourceAccount,
    requiredRole: "any",
    args: [nativeToScVal(BigInt(input.childId), { type: "u64" })],
  });
}

export async function buildCancelChildTx(input: {
  childId: number;
  sourceAccount: string;
}): Promise<PreparedTransaction> {
  const child = await getChild(input.childId);
  const parent = await getParent(child.parent_id);
  assertExpectedSigner(input.sourceAccount, parent.owner, "parent owner");

  return prepareContractTransaction({
    operation: "cancel_child",
    sourceAccount: input.sourceAccount,
    requiredSigner: parent.owner,
    requiredRole: "owner",
    args: [nativeToScVal(BigInt(input.childId), { type: "u64" })],
  });
}

export async function buildRefundParentTx(input: {
  parentId: number;
  sourceAccount: string;
}): Promise<PreparedTransaction> {
  const parent = await getParent(input.parentId);
  assertExpectedSigner(input.sourceAccount, parent.owner, "parent owner");

  return prepareContractTransaction({
    operation: "refund_parent",
    sourceAccount: input.sourceAccount,
    requiredSigner: parent.owner,
    requiredRole: "owner",
    args: [nativeToScVal(BigInt(input.parentId), { type: "u64" })],
  });
}

export async function buildCloseParentTx(input: {
  parentId: number;
  sourceAccount: string;
}): Promise<PreparedTransaction> {
  const parent = await getParent(input.parentId);
  assertExpectedSigner(input.sourceAccount, parent.owner, "parent owner");

  return prepareContractTransaction({
    operation: "close_parent",
    sourceAccount: input.sourceAccount,
    requiredSigner: parent.owner,
    requiredRole: "owner",
    args: [nativeToScVal(BigInt(input.parentId), { type: "u64" })],
  });
}

/**
 * Verifies a signed XDR invokes the configured AUREON contract, submits it to Stellar RPC,
 * and polls briefly for confirmation.
 */
export async function submitSignedTransaction(
  signedXdr: string,
  options?: {
    waitForConfirmation?: boolean;
    maxPollAttempts?: number;
    expectedOperation?: string;
    expectedChildId?: number;
    expectedSenderAddress?: string;
  },
): Promise<SubmittedTransactionResult> {
  const config = getConfig();
  const server = getRpcServer();

  let tx;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, config.STELLAR_NETWORK_PASSPHRASE);
  } catch {
    throw new ValidationError("Invalid signed transaction XDR for configured network.");
  }

  if (
    options?.expectedSenderAddress &&
    "source" in tx &&
    tx.source !== options.expectedSenderAddress
  ) {
    throw new ForbiddenError(
      "Signed transaction source account does not match the requested sender.",
    );
  }

  // Ensure this endpoint only relays transactions targeting the configured AUREON contract
  if ("operations" in tx && tx.operations.length > 0) {
    const valid = tx.operations.every((op) => {
      if (op.type !== "invokeHostFunction") return false;
      const hostFn = op.func;
      if (hostFn.type !== "hostFunctionTypeInvokeContract") return false;
      const invokedContract = Address.fromScAddress(
        hostFn.invokeContract.contractAddress,
      ).toString();
      if (invokedContract !== config.STELLAR_CONTRACT_ID) return false;
      if (
        options?.expectedOperation &&
        hostFn.invokeContract.functionName.toString() !== options.expectedOperation
      ) {
        return false;
      }
      if (options?.expectedChildId !== undefined) {
        const childArg = hostFn.invokeContract.args[0];
        if (!childArg) return false;
        const rawChildId = scValToNative(childArg);
        if (BigInt(String(rawChildId)) !== BigInt(options.expectedChildId)) {
          return false;
        }
      }
      return true;
    });
    if (!valid) {
      throw new ForbiddenError(
        "Transaction relay only permits invocations of the configured AUREON contract.",
      );
    }
  } else {
    throw new ValidationError("Transaction contains no operations.");
  }

  try {
    const sent = await server.sendTransaction(tx);
    const explorerUrl = getTxExplorerUrl(sent.hash);

    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      return {
        hash: sent.hash,
        status: "ERROR",
        explorerUrl,
        ...(sent.errorResult
          ? { errorResultXdr: sent.errorResult.toXDR("base64") }
          : {}),
      };
    }

    if (options?.waitForConfirmation === false) {
      return {
        hash: sent.hash,
        status: "PENDING",
        explorerUrl,
      };
    }

    const polled = await server.pollTransaction(sent.hash, {
      attempts: options?.maxPollAttempts ?? 15,
    });

    if (polled.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      let returnValue: unknown = undefined;
      if (polled.returnValue) {
        try {
          returnValue = serializeScValue(scValToNative(polled.returnValue));
        } catch {
          returnValue = undefined;
        }
      }
      return {
        hash: sent.hash,
        status: "SUCCESS",
        ledger: polled.ledger,
        createdAt: new Date(polled.createdAt * 1000).toISOString(),
        returnValue,
        explorerUrl,
      };
    }

    if (polled.status === rpc.Api.GetTransactionStatus.FAILED) {
      return {
        hash: sent.hash,
        status: "FAILED",
        ledger: polled.ledger,
        createdAt: new Date(polled.createdAt * 1000).toISOString(),
        explorerUrl,
      };
    }

    return {
      hash: sent.hash,
      status: "PENDING",
      explorerUrl,
    };
  } catch (error) {
    throw mapStellarError(error, "Failed to submit transaction to Stellar RPC.");
  }
}

export async function getTransactionStatus(
  hash: string,
): Promise<SubmittedTransactionResult> {
  const server = getRpcServer();
  const explorerUrl = getTxExplorerUrl(hash);

  try {
    const result = await server.getTransaction(hash);
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      let returnValue: unknown = undefined;
      if (result.returnValue) {
        try {
          returnValue = serializeScValue(scValToNative(result.returnValue));
        } catch {
          returnValue = undefined;
        }
      }
      return {
        hash,
        status: "SUCCESS",
        ledger: result.ledger,
        createdAt: new Date(result.createdAt * 1000).toISOString(),
        returnValue,
        explorerUrl,
      };
    }

    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      return {
        hash,
        status: "FAILED",
        ledger: result.ledger,
        createdAt: new Date(result.createdAt * 1000).toISOString(),
        explorerUrl,
      };
    }

    return {
      hash,
      status: "NOT_FOUND",
      explorerUrl,
    };
  } catch (error) {
    throw mapStellarError(error, `Unable to fetch status for transaction ${hash}.`);
  }
}

export interface HorizonTransactionSummary {
  hash: string;
  successful: boolean;
  ledger: number;
  createdAt: string;
  sourceAccount: string;
  feeCharged: string;
  operationCount: number;
  explorerUrl: string;
}

/**
 * Queries Stellar Horizon for real historical transactions for a given account.
 */
export async function getAccountTransactionsFromHorizon(
  accountAddress: string,
  limit = 20,
): Promise<HorizonTransactionSummary[]> {
  const config = getConfig();
  const safeLimit = Math.min(Math.max(1, limit), 100);
  const url = `${config.STELLAR_HORIZON_URL}/accounts/${encodeURIComponent(accountAddress)}/transactions?order=desc&limit=${safeLimit}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.STELLAR_RPC_TIMEOUT_MS);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (response.status === 404) {
      throw new NotFoundError(`Account ${accountAddress} was not found on Horizon.`);
    }
    if (!response.ok) {
      throw new ServiceUnavailableError(
        `Horizon returned HTTP ${response.status} while loading account transactions.`,
      );
    }
    const body = (await response.json()) as {
      _embedded?: {
        records?: Array<{
          hash: string;
          successful: boolean;
          ledger: number;
          created_at: string;
          source_account: string;
          fee_charged: string;
          operation_count: number;
        }>;
      };
    };

    const records = body._embedded?.records ?? [];
    return records.map((tx) => ({
      hash: tx.hash,
      successful: tx.successful,
      ledger: tx.ledger,
      createdAt: tx.created_at,
      sourceAccount: tx.source_account,
      feeCharged: tx.fee_charged,
      operationCount: tx.operation_count,
      explorerUrl: getTxExplorerUrl(tx.hash),
    }));
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ServiceUnavailableError) {
      throw error;
    }
    throw mapStellarError(error, "Unable to load transactions from Stellar Horizon.");
  } finally {
    clearTimeout(timer);
  }
}
