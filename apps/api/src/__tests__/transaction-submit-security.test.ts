import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../application.js";
import type { ChildOrder, ParentOrder } from "../blockchain/types.js";
import { getConfig } from "../config/env.js";
import { signSessionToken } from "../services/auth.js";
import {
  createParentAssetIntentChallenge,
  validateDisputeEvidenceReferences,
  validateSignedTransaction,
  type TransactionValidationDependencies,
} from "../services/transactionValidation.js";
import { ConflictError } from "../utils/errors.js";

const config = getConfig();
const app: FastifyInstance = await buildApp({ logger: false });

after(async () => {
  await app.close();
});

function buildSignedTx(params: {
  operation: string;
  args: xdr.ScVal[];
  signer: Keypair;
  source?: string;
  contractId?: string;
  sign?: boolean;
}): string {
  const source = params.source ?? params.signer.publicKey();
  const account = new Account(source, "1");
  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: config.STELLAR_NETWORK_PASSPHRASE,
  });
  const tx = builder
    .addOperation(
      new Contract(params.contractId ?? config.STELLAR_CONTRACT_ID).call(
        params.operation,
        ...params.args,
      ),
    )
    .setTimeout(60)
    .build();
  if (params.sign !== false) {
    tx.sign(params.signer);
  }
  return tx.toXDR();
}

function signAssetIntentMessage(keypair: Keypair, message: string): string {
  const sep53Message = Buffer.concat([
    Buffer.from("Stellar Signed Message:\n", "utf8"),
    Buffer.from(message, "utf8"),
  ]);
  const digest = crypto.createHash("sha256").update(sep53Message).digest();
  return Buffer.from(keypair.sign(digest)).toString("base64");
}

async function makeAssetIntentProof(params: {
  signedXdr: string;
  owner: Keypair;
  assetCode: "USDC" | "XLM";
  assetTokenAddress: string;
}) {
  const challenge = await createParentAssetIntentChallenge({
    signedXdr: params.signedXdr,
    actorAddress: params.owner.publicKey(),
    assetCode: params.assetCode,
    assetTokenAddress: params.assetTokenAddress,
  });
  return {
    challenge,
    proof: {
      nonce: challenge.nonce,
      expiresAt: challenge.expiresAt,
      signature: signAssetIntentMessage(params.owner, challenge.message),
    },
  };
}

function addressArg(address: string): xdr.ScVal {
  return Address.fromString(address).toScVal();
}

function u64Arg(value: number): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "u64" });
}

function i128Arg(value: bigint): xdr.ScVal {
  return nativeToScVal(value, { type: "i128" });
}

function fakeParent(overrides: Partial<ParentOrder> = {}): ParentOrder {
  const owner = Keypair.random().publicKey();
  const approver = Keypair.random().publicKey();
  const token = config.STELLAR_USDC_CONTRACT_ID;
  return {
    id: 1,
    owner,
    approver,
    total_budget: "100000000",
    funded_amount: "100000000",
    allocated_budget: "0",
    settled_amount: "0",
    refunded_amount: "0",
    unallocated_budget: "100000000",
    remaining_escrow: "100000000",
    open_child_count: 0,
    status: "Active",
    token_address: token,
    asset_code: "USDC",
    asset_token_address: token,
    total_budget_usdc: "10.00",
    funded_amount_usdc: "10.00",
    allocated_budget_usdc: "0.00",
    settled_amount_usdc: "0.00",
    refunded_amount_usdc: "0.00",
    remaining_escrow_usdc: "10.00",
    unallocated_budget_usdc: "10.00",
    explorer_url:
      "https://stellar.expert/explorer/testnet/contract/CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH",
    source: "stellar-soroban",
    ...overrides,
  };
}

function fakeChild(
  parent: ParentOrder,
  overrides: Partial<ChildOrder> = {},
): ChildOrder {
  return {
    id: 5,
    parent_id: parent.id,
    provider: Keypair.random().publicKey(),
    budget: "50000000",
    budget_usdc: "5.00",
    status: "Accepted",
    evidence_hash: null,
    submission_count: 1,
    rejection_reason: null,
    settled_amount: "0",
    settled_amount_usdc: "0.00",
    dispute_reason: null,
    dispute_resolution: null,
    dispute_resolution_label: null,
    asset_code: parent.asset_code,
    asset_token_address: parent.asset_token_address,
    explorer_url: parent.explorer_url,
    source: "stellar-soroban",
    ...overrides,
  };
}

function depsFor(params: {
  parents?: ParentOrder[];
  children?: ChildOrder[];
  checkSettlementEligibility?: TransactionValidationDependencies["checkSettlementEligibility"];
}): TransactionValidationDependencies {
  const parentMap = new Map((params.parents ?? []).map((parent) => [parent.id, parent]));
  const childMap = new Map((params.children ?? []).map((child) => [child.id, child]));
  return {
    config,
    loadParent: async (parentId) => {
      const parent = parentMap.get(parentId);
      if (!parent) throw new Error(`Missing test parent ${parentId}`);
      return parent;
    },
    loadChild: async (childId) => {
      const child = childMap.get(childId);
      if (!child) throw new Error(`Missing test child ${childId}`);
      return child;
    },
    ...(params.checkSettlementEligibility
      ? { checkSettlementEligibility: params.checkSettlementEligibility }
      : {}),
  };
}

describe("POST /api/transactions/submit authentication and signer checks", () => {
  it("rejects unauthenticated submissions", async () => {
    const owner = Keypair.random();
    const signedXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(Keypair.random().publicKey()),
        i128Arg(1_000_000n),
      ],
      signer: owner,
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/transactions/submit",
      payload: {
        signedXdr,
        operation: "create_parent",
        senderAddress: owner.publicKey(),
      },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error.code, "UNAUTHORIZED");
  });

  it("rejects malformed XDR and mismatched metadata before RPC submission", async () => {
    const owner = Keypair.random();
    const { token } = signSessionToken(owner.publicKey());
    const headers = { authorization: `Bearer ${token}` };

    const invalid = await app.inject({
      method: "POST",
      url: "/api/transactions/submit",
      headers,
      payload: { signedXdr: "x".repeat(40), operation: "create_parent" },
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.code, "VALIDATION_ERROR");

    const signedXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(Keypair.random().publicKey()),
        i128Arg(1_000_000n),
      ],
      signer: owner,
    });
    const spoofed = await app.inject({
      method: "POST",
      url: "/api/transactions/submit",
      headers,
      payload: {
        signedXdr,
        operation: "create_parent",
        parentId: 999,
        senderAddress: owner.publicKey(),
      },
    });
    assert.equal(spoofed.statusCode, 400);
    assert.equal(spoofed.json().error.code, "VALIDATION_ERROR");
  });

  it("rejects transactions signed by a key other than the authenticated wallet", async () => {
    const owner = Keypair.random();
    const other = Keypair.random();
    const { token } = signSessionToken(owner.publicKey());
    const signedXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(Keypair.random().publicKey()),
        i128Arg(1_000_000n),
      ],
      signer: other,
      source: owner.publicKey(),
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/transactions/submit",
      headers: { authorization: `Bearer ${token}` },
      payload: { signedXdr, operation: "create_parent" },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "FORBIDDEN");
  });
});

describe("Signed transaction validation", () => {
  it("accepts XLM and USDC Parent Orders only with a transaction-bound wallet asset intent", async () => {
    const owner = Keypair.random();
    const approver = Keypair.random();
    const xlmXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(approver.publicKey()),
        i128Arg(25_000_000n),
      ],
      signer: owner,
    });
    const { proof: xlmProof } = await makeAssetIntentProof({
      signedXdr: xlmXdr,
      owner,
      assetCode: "XLM",
      assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
    });

    const xlmCanonical = await validateSignedTransaction(
      {
        signedXdr: xlmXdr,
        actorAddress: owner.publicKey(),
        metadata: {
          operation: "create_parent",
          assetCode: "XLM",
          assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
          assetIntent: xlmProof,
        },
      },
      depsFor({}),
    );
    assert.equal(xlmCanonical.operation, "create_parent");
    assert.equal(xlmCanonical.senderAddress, owner.publicKey());
    assert.equal(xlmCanonical.amountStroops, "25000000");
    assert.equal(xlmCanonical.assetCode, "XLM");
    assert.equal(xlmCanonical.assetTokenAddress, config.STELLAR_XLM_CONTRACT_ID);

    const usdcXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(approver.publicKey()),
        i128Arg(25_000_000n),
      ],
      signer: owner,
    });
    const { proof: usdcProof } = await makeAssetIntentProof({
      signedXdr: usdcXdr,
      owner,
      assetCode: "USDC",
      assetTokenAddress: config.STELLAR_USDC_CONTRACT_ID,
    });
    const usdcCanonical = await validateSignedTransaction(
      {
        signedXdr: usdcXdr,
        actorAddress: owner.publicKey(),
        metadata: {
          operation: "create_parent",
          assetCode: "USDC",
          assetTokenAddress: config.STELLAR_USDC_CONTRACT_ID,
          assetIntent: usdcProof,
        },
      },
      depsFor({}),
    );
    assert.equal(usdcCanonical.assetCode, "USDC");
    assert.equal(usdcCanonical.assetTokenAddress, config.STELLAR_USDC_CONTRACT_ID);
  });

  it("rejects missing, expired, replayed-for-another-transaction, and tampered asset intents", async () => {
    const owner = Keypair.random();
    const approver = Keypair.random();
    const args = [
      addressArg(owner.publicKey()),
      addressArg(approver.publicKey()),
      i128Arg(25_000_000n),
    ];
    const signedXdr = buildSignedTx({ operation: "create_parent", args, signer: owner });
    const { challenge, proof } = await makeAssetIntentProof({
      signedXdr,
      owner,
      assetCode: "XLM",
      assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
    });

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
          metadata: {
            operation: "create_parent",
            assetCode: "XLM",
            assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
          },
        },
        depsFor({}),
      ),
      { code: "VALIDATION_ERROR" },
    );

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
          metadata: {
            operation: "create_parent",
            assetCode: "USDC",
            assetTokenAddress: config.STELLAR_USDC_CONTRACT_ID,
            assetIntent: proof,
          },
        },
        depsFor({}),
      ),
      { code: "FORBIDDEN" },
    );

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: buildSignedTx({
            operation: "create_parent",
            args: [
              addressArg(owner.publicKey()),
              addressArg(approver.publicKey()),
              i128Arg(25_000_001n),
            ],
            signer: owner,
          }),
          actorAddress: owner.publicKey(),
          metadata: {
            operation: "create_parent",
            assetCode: "XLM",
            assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
            assetIntent: proof,
          },
        },
        depsFor({}),
      ),
      { code: "FORBIDDEN" },
    );

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
          metadata: {
            operation: "create_parent",
            assetCode: "XLM",
            assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
            assetIntent: {
              ...proof,
              expiresAt: new Date(Date.now() - 1000).toISOString(),
            },
          },
        },
        depsFor({}),
      ),
      { code: "VALIDATION_ERROR" },
    );

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
          metadata: {
            operation: "create_parent",
            assetCode: "XLM",
            assetTokenAddress: config.STELLAR_USDC_CONTRACT_ID,
            assetIntent: proof,
          },
        },
        depsFor({}),
      ),
      { code: "VALIDATION_ERROR" },
    );

    const other = Keypair.random();
    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
          metadata: {
            operation: "create_parent",
            assetCode: "XLM",
            assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
            assetIntent: {
              ...proof,
              signature: signAssetIntentMessage(other, challenge.message),
            },
          },
        },
        depsFor({}),
      ),
      { code: "FORBIDDEN" },
    );
  });

  it("supports transaction-signed intent proofs for wallets without message signing", async () => {
    const owner = Keypair.random();
    const signedXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(Keypair.random().publicKey()),
        i128Arg(25_000_000n),
      ],
      signer: owner,
    });
    const { challenge, proof } = await makeAssetIntentProof({
      signedXdr,
      owner,
      assetCode: "XLM",
      assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
    });
    const challengeTx = TransactionBuilder.fromXDR(
      challenge.challengeXdr,
      config.STELLAR_NETWORK_PASSPHRASE,
    );
    if ("innerTransaction" in challengeTx) {
      throw new Error("Expected a normal transaction challenge.");
    }
    challengeTx.sign(owner);
    const canonical = await validateSignedTransaction(
      {
        signedXdr,
        actorAddress: owner.publicKey(),
        metadata: {
          assetCode: "XLM",
          assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
          assetIntent: {
            nonce: proof.nonce,
            expiresAt: proof.expiresAt,
            signedChallengeXdr: challengeTx.toXDR(),
          },
        },
      },
      depsFor({}),
    );
    assert.equal(canonical.assetCode, "XLM");
  });

  it("issues an authenticated, non-Soroban asset-intent challenge", async () => {
    const owner = Keypair.random();
    const { token } = signSessionToken(owner.publicKey());
    const signedXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(Keypair.random().publicKey()),
        i128Arg(25_000_000n),
      ],
      signer: owner,
    });
    const response = await app.inject({
      method: "POST",
      url: "/api/transactions/asset-intent",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        signedXdr,
        assetCode: "XLM",
        assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
      },
    });
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().data.assetCode, "XLM");
    const challenge = TransactionBuilder.fromXDR(
      response.json().data.challengeXdr,
      config.STELLAR_NETWORK_PASSPHRASE,
    );
    if ("innerTransaction" in challenge) {
      throw new Error("Expected a normal transaction challenge.");
    }
    assert.equal(challenge.operations[0]?.type, "manageData");
    assert.equal(challenge.memo.type, "text");
    if (!(challenge.memo.value instanceof Uint8Array)) {
      throw new Error("Expected a text memo value.");
    }
    assert.equal(
      Buffer.from(challenge.memo.value).toString("utf8"),
      "AUREON asset intent",
    );
  });

  it("rejects asset-intent challenge requests from a different wallet", async () => {
    const owner = Keypair.random();
    const other = Keypair.random();
    const { token } = signSessionToken(other.publicKey());
    const signedXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(Keypair.random().publicKey()),
        i128Arg(25_000_000n),
      ],
      signer: owner,
    });
    const response = await app.inject({
      method: "POST",
      url: "/api/transactions/asset-intent",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        signedXdr,
        assetCode: "XLM",
        assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
      },
    });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error.code, "FORBIDDEN");
  });

  it("rejects unsigned transactions, source mismatches, wrong contracts, and unknown functions", async () => {
    const owner = Keypair.random();
    const other = Keypair.random();
    const args = [
      addressArg(owner.publicKey()),
      addressArg(Keypair.random().publicKey()),
      i128Arg(1_000_000n),
    ];

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: buildSignedTx({
            operation: "create_parent",
            args,
            signer: owner,
            sign: false,
          }),
          actorAddress: owner.publicKey(),
        },
        depsFor({}),
      ),
      { code: "FORBIDDEN" },
    );

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: buildSignedTx({
            operation: "create_parent",
            args,
            signer: owner,
            source: other.publicKey(),
          }),
          actorAddress: owner.publicKey(),
        },
        depsFor({}),
      ),
      { code: "FORBIDDEN" },
    );

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: buildSignedTx({
            operation: "create_parent",
            args,
            signer: owner,
            contractId: config.STELLAR_XLM_CONTRACT_ID,
          }),
          actorAddress: owner.publicKey(),
        },
        depsFor({}),
      ),
      { code: "FORBIDDEN" },
    );

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: buildSignedTx({
            operation: "get_parent",
            args: [u64Arg(1)],
            signer: owner,
          }),
          actorAddress: owner.publicKey(),
        },
        depsFor({}),
      ),
      { code: "VALIDATION_ERROR" },
    );
  });

  it("rejects contract arguments encoded with the wrong Soroban value types", async () => {
    const owner = Keypair.random();
    const signedXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(Keypair.random().publicKey()),
        u64Arg(1),
      ],
      signer: owner,
    });
    await assert.rejects(
      validateSignedTransaction(
        { signedXdr, actorAddress: owner.publicKey() },
        depsFor({}),
      ),
      { code: "VALIDATION_ERROR" },
    );
  });

  it("rejects caller metadata that disagrees with the decoded signed transaction", async () => {
    const owner = Keypair.random();
    const approver = Keypair.random();
    const signedXdr = buildSignedTx({
      operation: "create_parent",
      args: [
        addressArg(owner.publicKey()),
        addressArg(approver.publicKey()),
        i128Arg(1_000_000n),
      ],
      signer: owner,
    });

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
          metadata: { operation: "fund_parent" },
        },
        depsFor({}),
      ),
      { code: "VALIDATION_ERROR" },
    );
    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
          metadata: { operation: "create_parent", amountStroops: "1" },
        },
        depsFor({}),
      ),
      { code: "VALIDATION_ERROR" },
    );
    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
          metadata: {
            operation: "create_parent",
            assetCode: "XLM",
            assetTokenAddress: config.STELLAR_USDC_CONTRACT_ID,
          },
        },
        depsFor({}),
      ),
      { code: "VALIDATION_ERROR" },
    );
  });

  it("rejects fund_parent token mismatches and accepts a matching XLM token", async () => {
    const owner = Keypair.random();
    const parent = fakeParent({
      id: 7,
      owner: owner.publicKey(),
      funded_amount: "0",
      funded_amount_usdc: "0.00",
      remaining_escrow: "100000000",
      token_address: null,
      asset_code: "XLM",
      asset_token_address: config.STELLAR_XLM_CONTRACT_ID,
    });
    const mismatchedXdr = buildSignedTx({
      operation: "fund_parent",
      args: [
        u64Arg(parent.id),
        addressArg(config.STELLAR_USDC_CONTRACT_ID),
        i128Arg(BigInt(parent.total_budget)),
      ],
      signer: owner,
    });

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: mismatchedXdr,
          actorAddress: owner.publicKey(),
          metadata: { operation: "fund_parent", parentId: parent.id },
        },
        depsFor({ parents: [parent] }),
      ),
      { code: "VALIDATION_ERROR" },
    );

    const matchingXdr = buildSignedTx({
      operation: "fund_parent",
      args: [
        u64Arg(parent.id),
        addressArg(config.STELLAR_XLM_CONTRACT_ID),
        i128Arg(BigInt(parent.total_budget)),
      ],
      signer: owner,
    });
    const canonical = await validateSignedTransaction(
      {
        signedXdr: matchingXdr,
        actorAddress: owner.publicKey(),
        metadata: {
          operation: "fund_parent",
          parentId: parent.id,
          assetCode: "XLM",
          assetTokenAddress: config.STELLAR_XLM_CONTRACT_ID,
          amountStroops: parent.total_budget,
          recipientAddress: config.STELLAR_CONTRACT_ID,
        },
      },
      depsFor({ parents: [parent] }),
    );
    assert.equal(canonical.assetCode, "XLM");
    assert.equal(canonical.assetTokenAddress, config.STELLAR_XLM_CONTRACT_ID);
    assert.equal(canonical.parentId, parent.id);
    assert.equal(canonical.amountStroops, parent.total_budget);
  });

  it("validates roles and state against actual Parent and Child Orders", async () => {
    const owner = Keypair.random();
    const approver = Keypair.random();
    const provider = Keypair.random();
    const parent = fakeParent({ id: 3, owner: owner.publicKey(), approver: approver.publicKey() });
    const child = fakeChild(parent, {
      id: 9,
      provider: provider.publicKey(),
      status: "Rejected",
    });
    const attacker = Keypair.random();

    const createChildXdr = buildSignedTx({
      operation: "create_child",
      args: [u64Arg(parent.id), addressArg(child.provider), i128Arg(10_000_000n)],
      signer: attacker,
    });
    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: createChildXdr,
          actorAddress: attacker.publicKey(),
          metadata: { operation: "create_child", parentId: parent.id },
        },
        depsFor({ parents: [parent] }),
      ),
      { code: "FORBIDDEN" },
    );

    const wrongProviderXdr = buildSignedTx({
      operation: "raise_dispute",
      args: [u64Arg(child.id), xdr.ScVal.scvString("Evidence rejected unfairly")],
      signer: attacker,
    });
    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: wrongProviderXdr,
          actorAddress: attacker.publicKey(),
        },
        depsFor({ parents: [parent], children: [child] }),
      ),
      { code: "FORBIDDEN" },
    );

    const mismatchReasonXdr = buildSignedTx({
      operation: "raise_dispute",
      args: [u64Arg(child.id), xdr.ScVal.scvString("Real signed reason")],
      signer: provider,
    });
    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr: mismatchReasonXdr,
          actorAddress: provider.publicKey(),
          metadata: { disputeReason: "Spoofed reason" },
        },
        depsFor({ parents: [parent], children: [child] }),
      ),
      { code: "VALIDATION_ERROR" },
    );

    const canonical = await validateSignedTransaction(
      {
        signedXdr: mismatchReasonXdr,
        actorAddress: provider.publicKey(),
        metadata: { disputeReason: "Real signed reason", parentId: parent.id, childId: child.id },
      },
      depsFor({ parents: [parent], children: [child] }),
    );
    assert.equal(canonical.disputeReason, "Real signed reason");
    assert.equal(canonical.childId, child.id);
    assert.equal(canonical.parentId, parent.id);
  });

  it("enforces settlement eligibility and canonical settlement metadata", async () => {
    const owner = Keypair.random();
    const approver = Keypair.random();
    const provider = Keypair.random();
    const parent = fakeParent({
      id: 11,
      owner: owner.publicKey(),
      approver: approver.publicKey(),
    });
    const child = fakeChild(parent, {
      id: 12,
      provider: provider.publicKey(),
      budget: "50000000",
      status: "Accepted",
    });
    const signedXdr = buildSignedTx({
      operation: "settle_child",
      args: [u64Arg(child.id)],
      signer: owner,
    });

    let eligibilityCalls = 0;
    const canonical = await validateSignedTransaction(
      {
        signedXdr,
        actorAddress: owner.publicKey(),
        metadata: {
          operation: "settle_child",
          parentId: parent.id,
          childId: child.id,
          recipientAddress: provider.publicKey(),
          amountStroops: child.budget,
        },
      },
      depsFor({
        parents: [parent],
        children: [child],
        checkSettlementEligibility: async (input) => {
          eligibilityCalls += 1;
          assert.equal(input.childOnchainId, child.id);
          assert.equal(input.onchainStatus, "Accepted");
          assert.equal(input.parentFundedAmount, parent.funded_amount);
          assert.equal(input.childProvider, provider.publicKey());
        },
      }),
    );
    assert.equal(eligibilityCalls, 1);
    assert.equal(canonical.recipientAddress, provider.publicKey());
    assert.equal(canonical.amountStroops, child.budget);

    await assert.rejects(
      validateSignedTransaction(
        {
          signedXdr,
          actorAddress: owner.publicKey(),
        },
        depsFor({
          parents: [parent],
          children: [child],
          checkSettlementEligibility: async () => {
            throw new ConflictError(
              "Dual verification gate blocked settlement (current decision: AWAITING_VERIFICATION).",
            );
          },
        }),
      ),
      { code: "CONFLICT" },
    );
  });

  it("only accepts dispute evidence belonging to the authenticated provider and child", async () => {
    await assert.doesNotReject(
      validateDisputeEvidenceReferences({
        evidenceIds: ["evidence-1"],
        childId: 12,
        actorAddress: "provider-wallet",
        loadEvidence: async () => ({
          child_onchain_id: 12,
          submitted_by: "provider-wallet",
        }),
      }),
    );

    await assert.rejects(
      validateDisputeEvidenceReferences({
        evidenceIds: ["evidence-2"],
        childId: 12,
        actorAddress: "provider-wallet",
        loadEvidence: async () => ({
          child_onchain_id: 99,
          submitted_by: "another-wallet",
        }),
      }),
      { code: "FORBIDDEN" },
    );
  });

  it("rejects dispute enum arguments that are not a Soroban symbol variant", async () => {
    const owner = Keypair.random();
    const parent = fakeParent({ id: 31, owner: owner.publicKey() });
    const child = fakeChild(parent, { id: 32, status: "Disputed" });
    const signedXdr = buildSignedTx({
      operation: "resolve_dispute",
      args: [
        u64Arg(child.id),
        xdr.ScVal.scvVec([xdr.ScVal.scvString("ReleasePayment")]),
      ],
      signer: owner,
    });
    await assert.rejects(
      validateSignedTransaction(
        { signedXdr, actorAddress: owner.publicKey() },
        depsFor({ parents: [parent], children: [child] }),
      ),
      { code: "VALIDATION_ERROR" },
    );
  });
});
