import crypto from "node:crypto";
import {
  Account,
  Address,
  Memo,
  Operation,
  Keypair,
  TransactionBuilder,
  scValToNative,
  type Transaction,
} from "@stellar/stellar-sdk";
import { getChild, getParent } from "../blockchain/aureon.js";
import {
  resolveSelectedAsset,
  type SelectedAsset,
} from "../blockchain/assets.js";
import type {
  ChildOrder,
  DisputeResolution,
  ParentOrder,
} from "../blockchain/types.js";
import { getConfig, type AppConfig } from "../config/env.js";
import {
  type AssetCode,
  isAssetCode,
} from "../utils/assets.js";
import { verifyStellarSignature } from "./auth.js";
import {
  ConflictError,
  ForbiddenError,
  ValidationError,
} from "../utils/errors.js";
import { MAX_STROOPS } from "../utils/money.js";
import { assertChildParticipant, assertParentOwner } from "./orderAccess.js";
import { assertSettlementEligibility } from "./verification.js";

export const RELAYABLE_CONTRACT_OPERATIONS = [
  "create_parent",
  "create_child",
  "fund_parent",
  "submit_work",
  "accept_work",
  "reject_work",
  "raise_dispute",
  "resolve_dispute",
  "settle_child",
  "cancel_child",
  "refund_parent",
  "close_parent",
] as const;

export type RelayableContractOperation =
  (typeof RELAYABLE_CONTRACT_OPERATIONS)[number];

export interface SubmittedTransactionMetadata {
  operation?: string | undefined;
  parentId?: number | undefined;
  childId?: number | undefined;
  senderAddress?: string | undefined;
  recipientAddress?: string | undefined;
  amountStroops?: string | undefined;
  assetCode?: string | undefined;
  assetTokenAddress?: string | undefined;
  tokenAddress?: string | undefined;
  disputeReason?: string | undefined;
  assetIntent?: ParentAssetIntentProof | undefined;
}

export interface ParentAssetIntentProof {
  nonce: string;
  expiresAt: string;
  signature?: string | undefined;
  signedChallengeXdr?: string | undefined;
}

/**
 * Canonical metadata decoded from the signed transaction and validated against
 * the current on-chain Parent/Child Order state. Route handlers must persist
 * and act on these values, never on caller-supplied metadata.
 */
export interface ValidatedSignedTransaction {
  operation: RelayableContractOperation;
  parentId: number | null;
  childId: number | null;
  senderAddress: string;
  recipientAddress: string | null;
  amountStroops: string | null;
  assetCode: AssetCode;
  assetTokenAddress: string;
  evidenceHash: string | null;
  rejectionReason: string | null;
  disputeReason: string | null;
  resolution: DisputeResolution | null;
}

export interface TransactionValidationDependencies {
  config?: AppConfig;
  loadParent?: (parentId: number) => Promise<ParentOrder>;
  loadChild?: (childId: number) => Promise<ChildOrder>;
  checkSettlementEligibility?: typeof assertSettlementEligibility;
}

export interface DisputeEvidenceReference {
  child_onchain_id: number;
  submitted_by: string;
}

const ACCOUNT_ADDRESS_PATTERN = /^G[A-Z2-7]{55}$/;
const CONTRACT_ADDRESS_PATTERN = /^C[A-Z2-7]{55}$/;
const MAX_REASON_LENGTH = 500;
const PARENT_ASSET_INTENT_TTL_MS = 5 * 60 * 1000;
const PARENT_ASSET_INTENT_DOMAIN = "AUREON Parent Asset Intent v1";
const PARENT_ASSET_INTENT_CHALLENGE_MEMO = "AUREON asset intent";

function isRelayableOperation(value: string): value is RelayableContractOperation {
  return (RELAYABLE_CONTRACT_OPERATIONS as readonly string[]).includes(value);
}

function parseSignedTransaction(signedXdr: string, config: AppConfig): Transaction {
  let parsed: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    parsed = TransactionBuilder.fromXDR(
      signedXdr,
      config.STELLAR_NETWORK_PASSPHRASE,
    );
  } catch {
    throw new ValidationError("Invalid signed transaction XDR for configured network.");
  }

  if ("innerTransaction" in parsed) {
    throw new ValidationError(
      "Fee-bump transactions are not accepted by the transaction relay.",
    );
  }

  return parsed;
}

function assertAuthenticatedSigner(tx: Transaction, actorAddress: string): void {
  if (tx.source !== actorAddress) {
    throw new ForbiddenError(
      "Signed transaction source account does not match the authenticated wallet.",
    );
  }

  const keypair = Keypair.fromPublicKey(actorAddress);
  const hash = tx.hash();
  for (const signature of tx.signatures) {
    try {
      if (keypair.verify(hash, signature.signature)) {
        return;
      }
    } catch {
      // Ignore malformed signature entries and keep checking remaining signatures.
    }
  }

  throw new ForbiddenError(
    "Signed transaction is not signed by the authenticated wallet.",
  );
}

function decodeInvocation(
  tx: Transaction,
  config: AppConfig,
): {
  operation: RelayableContractOperation;
  args: unknown[];
  rawArgs: readonly unknown[];
} {
  if (tx.operations.length !== 1) {
    throw new ValidationError(
      "Transaction must contain exactly one contract invocation operation.",
    );
  }
  const op = tx.operations[0];
  if (!op || op.type !== "invokeHostFunction") {
    throw new ValidationError(
      "Transaction must contain a single Soroban contract invocation operation.",
    );
  }
  const hostFn = op.func;
  if (hostFn.type !== "hostFunctionTypeInvokeContract") {
    throw new ValidationError(
      "Transaction must invoke an existing AUREON contract function.",
    );
  }

  let invokedContract: string;
  try {
    invokedContract = Address.fromScAddress(
      hostFn.invokeContract.contractAddress,
    ).toString();
  } catch {
    throw new ValidationError(
      "Transaction contract address could not be decoded.",
    );
  }
  if (invokedContract !== config.STELLAR_CONTRACT_ID) {
    throw new ForbiddenError(
      "Transaction relay only permits invocations of the configured AUREON contract.",
    );
  }

  const operationName = hostFn.invokeContract.functionName.toString();
  if (!isRelayableOperation(operationName)) {
    throw new ValidationError(
      `Unsupported AUREON contract operation: ${operationName}.`,
    );
  }

  let args: unknown[];
  try {
    args = hostFn.invokeContract.args.map((arg) => scValToNative(arg));
  } catch {
    throw new ValidationError(
      "Transaction contract arguments could not be decoded.",
    );
  }

  return { operation: operationName, args, rawArgs: hostFn.invokeContract.args };
}

function parentAssetIntentMessage(params: {
  actorAddress: string;
  transactionHash: string;
  asset: SelectedAsset;
  nonce: string;
  expiresAt: string;
  config: AppConfig;
}): string {
  return [
    PARENT_ASSET_INTENT_DOMAIN,
    `Network: ${params.config.STELLAR_NETWORK}`,
    `Network passphrase: ${params.config.STELLAR_NETWORK_PASSPHRASE}`,
    `Contract: ${params.config.STELLAR_CONTRACT_ID}`,
    `Wallet: ${params.actorAddress}`,
    `Transaction hash: ${params.transactionHash}`,
    `Asset: ${params.asset.assetCode}`,
    `Asset contract: ${params.asset.assetTokenAddress}`,
    `Nonce: ${params.nonce}`,
    `Expires: ${params.expiresAt}`,
  ].join("\n");
}

function parentAssetIntentDigest(message: string): string {
  return crypto.createHash("sha256").update(message, "utf8").digest("hex");
}

function readTextMemo(memo: Transaction["memo"]): string | null {
  if (memo.type !== "text" || !(memo.value instanceof Uint8Array)) {
    return null;
  }
  return Buffer.from(memo.value).toString("utf8");
}

function buildParentAssetIntentChallengeXdr(params: {
  actorAddress: string;
  digest: string;
  expiresAt: string;
  config: AppConfig;
}): string {
  const account = new Account(params.actorAddress, "0");
  const maxTime = Math.floor(new Date(params.expiresAt).getTime() / 1000);
  return new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: params.config.STELLAR_NETWORK_PASSPHRASE,
    timebounds: { minTime: 0, maxTime },
  })
    .addOperation(
      Operation.manageData({
        name: params.digest,
        value: null,
        source: params.actorAddress,
      }),
    )
    .addMemo(Memo.text(PARENT_ASSET_INTENT_CHALLENGE_MEMO))
    .build()
    .toXDR();
}

function verifyParentAssetIntentChallengeXdr(params: {
  actorAddress: string;
  digest: string;
  expiresAt: string;
  signedChallengeXdr: string;
  config: AppConfig;
}): void {
  let challenge: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    challenge = TransactionBuilder.fromXDR(
      params.signedChallengeXdr,
      params.config.STELLAR_NETWORK_PASSPHRASE,
    );
  } catch {
    throw new ValidationError("Invalid signed Parent Order asset-intent challenge.");
  }
  if ("innerTransaction" in challenge || challenge.source !== params.actorAddress) {
    throw new ForbiddenError("Asset-intent challenge source does not match the authenticated wallet.");
  }
  if (challenge.operations.length !== 1 || challenge.operations[0]?.type !== "manageData") {
    throw new ValidationError("Asset-intent challenge has an unexpected operation.");
  }
  const [operation] = challenge.operations;
  if (
    !operation ||
    operation.name !== params.digest ||
    operation.value != null ||
    operation.source !== params.actorAddress ||
    readTextMemo(challenge.memo) !== PARENT_ASSET_INTENT_CHALLENGE_MEMO ||
    !challenge.timeBounds ||
    Number(challenge.timeBounds.maxTime) !==
      Math.floor(new Date(params.expiresAt).getTime() / 1000)
  ) {
    throw new ValidationError("Asset-intent challenge does not match the signed intent.");
  }
  assertAuthenticatedSigner(challenge, params.actorAddress);
}

export async function createParentAssetIntentChallenge(params: {
  signedXdr: string;
  actorAddress: string;
  assetCode?: string | undefined;
  assetTokenAddress?: string | undefined;
}): Promise<{
  assetCode: AssetCode;
  assetTokenAddress: string;
  nonce: string;
  expiresAt: string;
  message: string;
  challengeXdr: string;
}> {
  const config = getConfig();
  const transaction = parseSignedTransaction(params.signedXdr, config);
  assertAuthenticatedSigner(transaction, params.actorAddress);
  const invocation = decodeInvocation(transaction, config);
  if (invocation.operation !== "create_parent") {
    throw new ValidationError("Asset intent may only be signed for Parent Order creation.");
  }
  assertArgTypes(invocation.rawArgs, ["scvAddress", "scvAddress", "scvI128"], "create_parent");
  assertArgCount(invocation.args, 3, "create_parent");
  if (decodeAccountAddress(invocation.args[0], "owner") !== params.actorAddress) {
    throw new ForbiddenError("Authenticated wallet must match the Parent Order owner.");
  }
  decodeAccountAddress(invocation.args[1], "approver");
  decodeAmount(invocation.args[2], "total budget");

  const asset = resolveSelectedAsset(
    {
      assetCode: params.assetCode,
      tokenAddress: params.assetTokenAddress,
    },
    config,
  );
  const nonce = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + PARENT_ASSET_INTENT_TTL_MS).toISOString();
  const message = parentAssetIntentMessage({
    actorAddress: params.actorAddress,
    transactionHash: Buffer.from(transaction.hash()).toString("hex"),
    asset,
    nonce,
    expiresAt,
    config,
  });
  const digest = parentAssetIntentDigest(message);
  return {
    ...asset,
    nonce,
    expiresAt,
    message,
    challengeXdr: buildParentAssetIntentChallengeXdr({
      actorAddress: params.actorAddress,
      digest,
      expiresAt,
      config,
    }),
  };
}

function verifyParentAssetIntent(params: {
  transaction: Transaction;
  actorAddress: string;
  asset: SelectedAsset;
  proof: ParentAssetIntentProof;
  config: AppConfig;
}): void {
  const { proof } = params;
  if (!/^[0-9a-f]{48}$/.test(proof.nonce)) {
    throw new ValidationError("Asset-intent nonce is invalid.");
  }
  const expiresAtMs = Date.parse(proof.expiresAt);
  if (
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= Date.now() ||
    expiresAtMs > Date.now() + PARENT_ASSET_INTENT_TTL_MS + 5_000
  ) {
    throw new ValidationError("Asset-intent signature is expired or has an invalid expiry.");
  }
  const message = parentAssetIntentMessage({
    actorAddress: params.actorAddress,
    transactionHash: Buffer.from(params.transaction.hash()).toString("hex"),
    asset: params.asset,
    nonce: proof.nonce,
    expiresAt: proof.expiresAt,
    config: params.config,
  });
  if (proof.signature && proof.signedChallengeXdr) {
    throw new ValidationError("Provide only one asset-intent signature proof.");
  }
  if (proof.signature) {
    if (!verifyStellarSignature(params.actorAddress, message, proof.signature)) {
      throw new ForbiddenError("Parent Order asset intent is not signed by the authenticated wallet.");
    }
    return;
  }
  if (proof.signedChallengeXdr) {
    verifyParentAssetIntentChallengeXdr({
      actorAddress: params.actorAddress,
      digest: parentAssetIntentDigest(message),
      expiresAt: proof.expiresAt,
      signedChallengeXdr: proof.signedChallengeXdr,
      config: params.config,
    });
    return;
  }
  throw new ValidationError("Parent Order asset intent requires a wallet signature.");
}

function assertArgTypes(
  rawArgs: readonly unknown[],
  expected: readonly string[],
  operation: RelayableContractOperation,
): void {
  if (
    rawArgs.length !== expected.length ||
    rawArgs.some((arg, index) => {
      if (arg === null || typeof arg !== "object" || !("type" in arg)) {
        return true;
      }
      return arg.type !== expected[index];
    })
  ) {
    throw new ValidationError(
      `${operation} arguments do not match the contract's expected types.`,
    );
  }
}

function assertArgCount(
  args: unknown[],
  expected: number,
  operation: RelayableContractOperation,
): void {
  if (args.length !== expected) {
    throw new ValidationError(
      `${operation} requires exactly ${expected} contract arguments.`,
    );
  }
}

function decodeAccountAddress(value: unknown, label: string): string {
  if (typeof value !== "string" || !ACCOUNT_ADDRESS_PATTERN.test(value)) {
    throw new ValidationError(`Invalid ${label} account address in signed transaction.`);
  }
  try {
    Address.fromString(value);
  } catch {
    throw new ValidationError(`Invalid ${label} account address in signed transaction.`);
  }
  return value;
}

function decodeContractAddress(value: unknown, label: string): string {
  if (typeof value !== "string" || !CONTRACT_ADDRESS_PATTERN.test(value)) {
    throw new ValidationError(`Invalid ${label} contract address in signed transaction.`);
  }
  try {
    Address.fromString(value);
  } catch {
    throw new ValidationError(`Invalid ${label} contract address in signed transaction.`);
  }
  return value;
}

function decodePositiveBigInt(value: unknown, label: string): bigint {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new ValidationError(`${label} must be a positive integer.`);
  }
  return value;
}

function decodePositiveId(value: unknown, label: string): number {
  const parsed = decodePositiveBigInt(value, label);
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new ValidationError(`${label} is out of supported range.`);
  }
  return Number(parsed);
}

function decodeAmount(value: unknown, label: string): bigint {
  const amount = decodePositiveBigInt(value, label);
  if (amount > MAX_STROOPS) {
    throw new ValidationError(`${label} exceeds the supported token range.`);
  }
  return amount;
}

function decodeReason(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new ValidationError(`${label} must not be empty.`);
  }
  if (value.length > MAX_REASON_LENGTH) {
    throw new ValidationError(
      `${label} must be at most ${MAX_REASON_LENGTH} characters.`,
    );
  }
  return value;
}

function decodeEvidenceHash(value: unknown): string {
  if (!(value instanceof Uint8Array) || value.length !== 32) {
    throw new ValidationError(
      "Evidence hash must be exactly 32 bytes in signed transaction.",
    );
  }
  const hex = Buffer.from(value).toString("hex");
  if (/^0+$/.test(hex)) {
    throw new ValidationError("Evidence hash cannot be all zeroes.");
  }
  return hex;
}

function decodeResolution(value: unknown): DisputeResolution {
  const raw = Array.isArray(value) && value.length === 1 ? value[0] : value;
  if (raw !== "ReleasePayment" && raw !== "UpholdRejection") {
    throw new ValidationError(
      "Dispute resolution must be ReleasePayment or UpholdRejection.",
    );
  }
  return raw;
}

function assertResolutionScVal(value: unknown): void {
  if (
    value === null ||
    typeof value !== "object" ||
    !("vec" in value) ||
    !Array.isArray(value.vec) ||
    value.vec.length !== 1 ||
    value.vec[0] === null ||
    typeof value.vec[0] !== "object" ||
    !("type" in value.vec[0]) ||
    value.vec[0].type !== "scvSymbol"
  ) {
    throw new ValidationError(
      "Dispute resolution must use a single Soroban enum symbol variant.",
    );
  }
}

function resolveKnownOrderAsset(
  parent: ParentOrder,
  config: AppConfig,
): SelectedAsset {
  if (!isAssetCode(parent.asset_code)) {
    throw new ValidationError(
      "Parent Order asset metadata is not a supported configured asset.",
    );
  }
  const resolved = resolveSelectedAsset(
    {
      assetCode: parent.asset_code,
      tokenAddress: parent.asset_token_address,
    },
    config,
  );
  if (
    parent.token_address !== null &&
    parent.token_address !== resolved.assetTokenAddress
  ) {
    throw new ValidationError(
      "Parent Order token address does not match its selected asset.",
    );
  }
  return resolved;
}

function assertMetadataMatches(
  metadata: SubmittedTransactionMetadata | undefined,
  canonical: ValidatedSignedTransaction,
): void {
  if (!metadata) return;

  if (
    metadata.operation !== undefined &&
    metadata.operation !== canonical.operation
  ) {
    throw new ValidationError(
      "Submitted operation does not match the signed transaction.",
    );
  }
  if (metadata.parentId !== undefined && metadata.parentId !== canonical.parentId) {
    throw new ValidationError(
      "Submitted parentId does not match the signed transaction.",
    );
  }
  if (metadata.childId !== undefined && metadata.childId !== canonical.childId) {
    throw new ValidationError(
      "Submitted childId does not match the signed transaction.",
    );
  }
  if (
    metadata.senderAddress !== undefined &&
    metadata.senderAddress !== canonical.senderAddress
  ) {
    throw new ValidationError(
      "Submitted senderAddress does not match the authenticated signer.",
    );
  }
  if (
    metadata.recipientAddress !== undefined &&
    metadata.recipientAddress !== canonical.recipientAddress
  ) {
    throw new ValidationError(
      "Submitted recipientAddress does not match the signed transaction.",
    );
  }
  if (metadata.amountStroops !== undefined) {
    if (
      canonical.amountStroops === null ||
      metadata.amountStroops !== canonical.amountStroops
    ) {
      throw new ValidationError(
        "Submitted amountStroops does not match the signed transaction.",
      );
    }
  }
  if (
    metadata.assetCode !== undefined &&
    metadata.assetCode !== canonical.assetCode
  ) {
    throw new ValidationError(
      "Submitted assetCode does not match the Order selected asset.",
    );
  }
  if (
    metadata.assetTokenAddress !== undefined &&
    metadata.tokenAddress !== undefined &&
    metadata.assetTokenAddress !== metadata.tokenAddress
  ) {
    throw new ValidationError("Conflicting asset token contract addresses supplied.");
  }
  const submittedToken = metadata.assetTokenAddress ?? metadata.tokenAddress;
  if (
    submittedToken !== undefined &&
    submittedToken !== canonical.assetTokenAddress
  ) {
    throw new ValidationError(
      "Submitted asset token address does not match the Order selected asset.",
    );
  }
  if (
    metadata.disputeReason !== undefined &&
    metadata.disputeReason !== canonical.disputeReason
  ) {
    throw new ValidationError(
      "Submitted disputeReason does not match the signed transaction.",
    );
  }
}

async function loadChildContext(
  childId: number,
  deps: {
    loadParent: (parentId: number) => Promise<ParentOrder>;
    loadChild: (childId: number) => Promise<ChildOrder>;
    config: AppConfig;
  },
): Promise<{ child: ChildOrder; parent: ParentOrder; asset: SelectedAsset }> {
  const child = await deps.loadChild(childId);
  const parent = await deps.loadParent(child.parent_id);
  const asset = resolveKnownOrderAsset(parent, deps.config);
  return { child, parent, asset };
}

function baseCanonical(
  operation: RelayableContractOperation,
  senderAddress: string,
  asset: SelectedAsset,
): ValidatedSignedTransaction {
  return {
    operation,
    parentId: null,
    childId: null,
    senderAddress,
    recipientAddress: null,
    amountStroops: null,
    assetCode: asset.assetCode,
    assetTokenAddress: asset.assetTokenAddress,
    evidenceHash: null,
    rejectionReason: null,
    disputeReason: null,
    resolution: null,
  };
}

export async function validateSignedTransaction(
  params: {
    signedXdr: string;
    actorAddress: string;
    metadata?: SubmittedTransactionMetadata | undefined;
  },
  deps: TransactionValidationDependencies = {},
): Promise<ValidatedSignedTransaction> {
  const config = deps.config ?? getConfig();
  const loadParent = deps.loadParent ?? getParent;
  const loadChild = deps.loadChild ?? getChild;
  const checkSettlementEligibility =
    deps.checkSettlementEligibility ?? assertSettlementEligibility;
  const actorAddress = params.actorAddress;
  if (!ACCOUNT_ADDRESS_PATTERN.test(actorAddress)) {
    throw new ForbiddenError("Authenticated wallet address is invalid.");
  }

  const tx = parseSignedTransaction(params.signedXdr, config);
  assertAuthenticatedSigner(tx, actorAddress);
  const { operation, args, rawArgs } = decodeInvocation(tx, config);
  const operationArgTypes: Record<RelayableContractOperation, readonly string[]> = {
    create_parent: ["scvAddress", "scvAddress", "scvI128"],
    create_child: ["scvU64", "scvAddress", "scvI128"],
    fund_parent: ["scvU64", "scvAddress", "scvI128"],
    submit_work: ["scvU64", "scvBytes"],
    accept_work: ["scvU64"],
    reject_work: ["scvU64", "scvString"],
    raise_dispute: ["scvU64", "scvString"],
    resolve_dispute: ["scvU64", "scvVec"],
    settle_child: ["scvU64"],
    cancel_child: ["scvU64"],
    refund_parent: ["scvU64"],
    close_parent: ["scvU64"],
  };
  assertArgTypes(rawArgs, operationArgTypes[operation], operation);
  const metadata = params.metadata;
  if (
    metadata?.assetTokenAddress !== undefined &&
    metadata?.tokenAddress !== undefined &&
    metadata.assetTokenAddress !== metadata.tokenAddress
  ) {
    throw new ValidationError("Conflicting asset token contract addresses supplied.");
  }

  let canonical: ValidatedSignedTransaction;

  switch (operation) {
    case "create_parent": {
      assertArgCount(args, 3, operation);
      const owner = decodeAccountAddress(args[0], "owner");
      const approver = decodeAccountAddress(args[1], "approver");
      const totalBudget = decodeAmount(args[2], "total budget");
      if (owner !== actorAddress) {
        throw new ForbiddenError(
          "Authenticated wallet must match the Parent Order owner in the signed transaction.",
        );
      }
      if (!metadata?.assetIntent) {
        throw new ValidationError(
          "Parent Order creation requires a wallet-signed asset intent.",
        );
      }
      const selectedAsset = resolveSelectedAsset(
        {
          assetCode: metadata.assetCode,
          tokenAddress: metadata.assetTokenAddress ?? metadata.tokenAddress,
        },
        config,
      );
      verifyParentAssetIntent({
        transaction: tx,
        actorAddress,
        asset: selectedAsset,
        proof: metadata.assetIntent,
        config,
      });
      canonical = {
        ...baseCanonical(operation, actorAddress, selectedAsset),
        amountStroops: totalBudget.toString(),
      };
      break;
    }

    case "create_child": {
      assertArgCount(args, 3, operation);
      const parentId = decodePositiveId(args[0], "parent ID");
      const provider = decodeAccountAddress(args[1], "provider");
      const budget = decodeAmount(args[2], "child budget");
      const parent = await loadParent(parentId);
      assertParentOwner(parent, actorAddress);
      const asset = resolveKnownOrderAsset(parent, config);
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (BigInt(parent.refunded_amount) !== 0n) {
        throw new ConflictError(
          "Refunded Parent Orders cannot allocate funds to new child work.",
        );
      }
      if (budget > BigInt(parent.unallocated_budget)) {
        throw new ConflictError(
          "Child budget exceeds the Parent Order unallocated budget.",
        );
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId,
        recipientAddress: provider,
        amountStroops: budget.toString(),
      };
      break;
    }

    case "fund_parent": {
      assertArgCount(args, 3, operation);
      const parentId = decodePositiveId(args[0], "parent ID");
      const tokenAddress = decodeContractAddress(args[1], "funding token");
      const amount = decodeAmount(args[2], "funding amount");
      const parent = await loadParent(parentId);
      assertParentOwner(parent, actorAddress);
      const parentAsset = resolveKnownOrderAsset(parent, config);
      const submittedAsset = resolveSelectedAsset({ tokenAddress }, config);
      if (
        submittedAsset.assetCode !== parentAsset.assetCode ||
        submittedAsset.assetTokenAddress !== parentAsset.assetTokenAddress
      ) {
        throw new ValidationError(
          `Funding token does not match the Parent Order selected asset (${parentAsset.assetCode}).`,
        );
      }
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (BigInt(parent.funded_amount) !== 0n) {
        throw new ConflictError("Parent order is already funded.");
      }
      if (amount !== BigInt(parent.total_budget)) {
        throw new ValidationError(
          "Funding amount must match the Parent Order total budget.",
        );
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, parentAsset),
        parentId,
        recipientAddress: config.STELLAR_CONTRACT_ID,
        amountStroops: amount.toString(),
      };
      break;
    }

    case "submit_work": {
      assertArgCount(args, 2, operation);
      const childId = decodePositiveId(args[0], "child ID");
      const evidenceHash = decodeEvidenceHash(args[1]);
      const { child, parent, asset } = await loadChildContext(childId, {
        loadParent,
        loadChild,
        config,
      });
      if (child.provider !== actorAddress) {
        throw new ForbiddenError(
          "Authenticated wallet must match the assigned child provider.",
        );
      }
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (BigInt(parent.funded_amount) <= 0n) {
        throw new ConflictError("Parent escrow is not funded.");
      }
      if (child.status !== "Created" && child.status !== "Rejected") {
        throw new ConflictError(
          `Child order status is "${child.status}"; work can only be submitted for Created or Rejected child orders.`,
        );
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId: child.parent_id,
        childId,
        evidenceHash,
      };
      break;
    }

    case "accept_work": {
      assertArgCount(args, 1, operation);
      const childId = decodePositiveId(args[0], "child ID");
      const { child, parent, asset } = await loadChildContext(childId, {
        loadParent,
        loadChild,
        config,
      });
      if (parent.approver !== actorAddress) {
        throw new ForbiddenError(
          "Authenticated wallet must match the Parent Order approver.",
        );
      }
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (child.status !== "Submitted") {
        throw new ConflictError(
          `Child order status is "${child.status}"; only Submitted work can be accepted.`,
        );
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId: child.parent_id,
        childId,
      };
      break;
    }

    case "reject_work": {
      assertArgCount(args, 2, operation);
      const childId = decodePositiveId(args[0], "child ID");
      const reason = decodeReason(args[1], "rejection reason");
      const { child, parent, asset } = await loadChildContext(childId, {
        loadParent,
        loadChild,
        config,
      });
      if (parent.approver !== actorAddress) {
        throw new ForbiddenError(
          "Authenticated wallet must match the Parent Order approver.",
        );
      }
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (child.status !== "Submitted") {
        throw new ConflictError(
          `Child order status is "${child.status}"; only Submitted work can be rejected.`,
        );
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId: child.parent_id,
        childId,
        rejectionReason: reason,
      };
      break;
    }

    case "raise_dispute": {
      assertArgCount(args, 2, operation);
      const childId = decodePositiveId(args[0], "child ID");
      const reason = decodeReason(args[1], "dispute reason");
      const { child, parent, asset } = await loadChildContext(childId, {
        loadParent,
        loadChild,
        config,
      });
      if (child.provider !== actorAddress) {
        throw new ForbiddenError(
          "Authenticated wallet must match the assigned child provider.",
        );
      }
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (child.status !== "Rejected") {
        throw new ConflictError(
          `Child order status is "${child.status}"; disputes can only be raised for Rejected work.`,
        );
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId: child.parent_id,
        childId,
        disputeReason: reason,
      };
      break;
    }

    case "resolve_dispute": {
      assertArgCount(args, 2, operation);
      assertResolutionScVal(rawArgs[1]);
      const childId = decodePositiveId(args[0], "child ID");
      const resolution = decodeResolution(args[1]);
      const { child, parent, asset } = await loadChildContext(childId, {
        loadParent,
        loadChild,
        config,
      });
      if (parent.owner !== actorAddress) {
        throw new ForbiddenError(
          "Authenticated wallet must match the Parent Order owner.",
        );
      }
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (child.status !== "Disputed") {
        throw new ConflictError(
          `Child order status is "${child.status}"; only Disputed child orders can be resolved.`,
        );
      }
      if (child.dispute_resolution !== null) {
        throw new ConflictError("This dispute has already been resolved.");
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId: child.parent_id,
        childId,
        recipientAddress:
          resolution === "ReleasePayment" ? child.provider : parent.owner,
        amountStroops: child.budget,
        resolution,
      };
      break;
    }

    case "settle_child": {
      assertArgCount(args, 1, operation);
      const childId = decodePositiveId(args[0], "child ID");
      const { child, parent, asset } = await loadChildContext(childId, {
        loadParent,
        loadChild,
        config,
      });
      assertChildParticipant(child, parent, actorAddress);
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (BigInt(child.budget) > BigInt(parent.remaining_escrow)) {
        throw new ConflictError(
          "Child budget exceeds the Parent Order remaining escrow.",
        );
      }
      await checkSettlementEligibility({
        childOnchainId: child.id,
        onchainStatus: child.status,
        parentFundedAmount: parent.funded_amount,
        submissionCount: child.submission_count,
        childProvider: child.provider,
        parentOwner: parent.owner,
        parentApprover: parent.approver,
      });
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId: child.parent_id,
        childId,
        recipientAddress: child.provider,
        amountStroops: child.budget,
      };
      break;
    }

    case "cancel_child": {
      assertArgCount(args, 1, operation);
      const childId = decodePositiveId(args[0], "child ID");
      const { child, parent, asset } = await loadChildContext(childId, {
        loadParent,
        loadChild,
        config,
      });
      assertParentOwner(parent, actorAddress);
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (child.status !== "Created" && child.status !== "Rejected") {
        throw new ConflictError(
          `Child order status is "${child.status}"; only Created or Rejected child orders can be cancelled.`,
        );
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId: child.parent_id,
        childId,
        amountStroops: child.budget,
      };
      break;
    }

    case "refund_parent": {
      assertArgCount(args, 1, operation);
      const parentId = decodePositiveId(args[0], "parent ID");
      const parent = await loadParent(parentId);
      assertParentOwner(parent, actorAddress);
      const asset = resolveKnownOrderAsset(parent, config);
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (parent.open_child_count !== 0) {
        throw new ConflictError(
          "All child obligations must be resolved before refunding a Parent Order.",
        );
      }
      const remaining = BigInt(parent.remaining_escrow);
      if (remaining <= 0n) {
        throw new ConflictError("No remaining escrow balance is available to refund.");
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId,
        recipientAddress: parent.owner,
        amountStroops: remaining.toString(),
      };
      break;
    }

    case "close_parent": {
      assertArgCount(args, 1, operation);
      const parentId = decodePositiveId(args[0], "parent ID");
      const parent = await loadParent(parentId);
      assertParentOwner(parent, actorAddress);
      const asset = resolveKnownOrderAsset(parent, config);
      if (parent.status !== "Active") {
        throw new ConflictError("Parent order is not active.");
      }
      if (parent.open_child_count !== 0) {
        throw new ConflictError(
          "All child obligations must be resolved before closing a Parent Order.",
        );
      }
      if (
        BigInt(parent.settled_amount) + BigInt(parent.refunded_amount) !==
        BigInt(parent.funded_amount)
      ) {
        throw new ConflictError(
          "Settled plus refunded amounts must equal funded escrow before closing.",
        );
      }
      canonical = {
        ...baseCanonical(operation, actorAddress, asset),
        parentId,
      };
      break;
    }
  }

  assertMetadataMatches(metadata, canonical);
  return canonical;
}

export async function validateDisputeEvidenceReferences(params: {
  evidenceIds: string[];
  childId: number;
  actorAddress: string;
  loadEvidence: (id: string) => Promise<DisputeEvidenceReference>;
}): Promise<void> {
  for (const evidenceId of params.evidenceIds) {
    const evidence = await params.loadEvidence(evidenceId);
    if (
      evidence.child_onchain_id !== params.childId ||
      evidence.submitted_by !== params.actorAddress
    ) {
      throw new ForbiddenError(
        "Dispute evidence must belong to the authenticated provider and Child Order.",
      );
    }
  }
}
