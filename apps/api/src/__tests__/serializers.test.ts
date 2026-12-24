import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeChildOrder,
  normalizeEnumTag,
  normalizeParentOrder,
  serializeScValue,
  unwrapRustResult,
} from "../blockchain/serializers.js";
import {
  ContractCallError,
  extractContractErrorCode,
  mapStellarError,
} from "../utils/errors.js";
import { formatStroopsToUsdc, parseAmountToStroops } from "../utils/money.js";

const CONTRACT_ID = "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH";
const EXPLORER = "https://stellar.expert/explorer/testnet";
const OWNER = "GCQLIV2IRXOYH63BFJ4PPPWH4HDNS446WXL7RVDQ5JBE6XYDEV33G5YQ";
const APPROVER = "GCP6SNDU5CSGLP6AVLYGHXBEHLEM3RDT56LBPBB6LC2NHIPUQUEPOJXD";
const PROVIDER = "GAC55QXQXWHMAYRVQJ3QNFMTTLZD2FFBEMKLULARWUNSFFS7UGLCUUJC";
const TOKEN = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

describe("money helpers", () => {
  it("formats stroops accurately without floating point drift", () => {
    assert.equal(formatStroopsToUsdc(200_000_000n), "20.00");
    assert.equal(formatStroopsToUsdc("140000000"), "14.00");
    assert.equal(formatStroopsToUsdc("60000000"), "6.00");
    assert.equal(formatStroopsToUsdc("12345678"), "1.2345678");
    assert.equal(formatStroopsToUsdc(0n), "0.00");
  });

  it("parses decimal USDC strings to stroops", () => {
    assert.equal(parseAmountToStroops("20"), 200_000_000n);
    assert.equal(parseAmountToStroops("6.5"), 65_000_000n);
    assert.equal(parseAmountToStroops("0.0000001"), 1n);
    assert.throws(() => parseAmountToStroops("0"));
    assert.throws(() => parseAmountToStroops("-5"));
    assert.throws(() => parseAmountToStroops("1.12345678"));
  });
});

describe("Soroban serializers", () => {
  it("serializes bigint, Uint8Array, and spec enums safely", () => {
    const hash = new Uint8Array(32).fill(0xab);
    const out = serializeScValue({
      amount: 200_000_000n,
      status: { tag: "Closed" },
      hash,
      nested: [{ tag: "Settled", values: undefined }],
    }) as Record<string, unknown>;

    assert.equal(out.amount, "200000000");
    assert.equal(out.status, "Closed");
    assert.equal(out.hash, "ab".repeat(32));
    assert.deepEqual(out.nested, ["Settled"]);
  });

  it("unwraps RustResult Ok and maps Err to ContractCallError", () => {
    const ok = {
      isOk: () => true,
      isErr: () => false,
      unwrap: () => ({ hello: "world" }),
    };
    assert.deepEqual(unwrapRustResult(ok), { hello: "world" });

    const err = {
      isOk: () => false,
      isErr: () => true,
      unwrapErr: () => 1,
    };
    assert.throws(
      () => unwrapRustResult(err),
      (e: unknown) =>
        e instanceof ContractCallError &&
        e.statusCode === 404 &&
        e.contractErrorCode === 1,
    );
  });

  it("normalizes enum tags", () => {
    assert.equal(normalizeEnumTag("Active"), "Active");
    assert.equal(normalizeEnumTag({ tag: "Closed" }), "Closed");
    assert.equal(normalizeEnumTag(["Settled"]), "Settled");
    assert.throws(() => normalizeEnumTag(123));
  });

  it("normalizes ParentOrder matching Parent 2 accounting", () => {
    const parent = normalizeParentOrder(
      2,
      {
        isOk: () => true,
        isErr: () => false,
        unwrap: () => ({
          owner: OWNER,
          approver: APPROVER,
          total_budget: 200_000_000n,
          funded_amount: 200_000_000n,
          allocated_budget: 140_000_000n,
          settled_amount: 140_000_000n,
          refunded_amount: 60_000_000n,
          open_child_count: 0,
          status: { tag: "Closed" },
          token_address: TOKEN,
        }),
      },
      EXPLORER,
      CONTRACT_ID,
    );

    assert.equal(parent.id, 2);
    assert.equal(parent.status, "Closed");
    assert.equal(parent.funded_amount_usdc, "20.00");
    assert.equal(parent.settled_amount_usdc, "14.00");
    assert.equal(parent.refunded_amount_usdc, "6.00");
    assert.equal(parent.remaining_escrow_usdc, "0.00");
    assert.equal(parent.unallocated_budget_usdc, "6.00");
  });

  it("normalizes ChildOrder with dispute resolution labels", () => {
    const child = normalizeChildOrder(
      4,
      {
        parent_id: 2n,
        provider: PROVIDER,
        budget: 80_000_000n,
        status: { tag: "Settled" },
        evidence_hash: new Uint8Array(32).fill(0x5f),
        submission_count: 1,
        rejection_reason: "Needs verification",
        settled_amount: 80_000_000n,
        dispute_reason: "Verified",
        dispute_resolution: true,
      },
      EXPLORER,
      CONTRACT_ID,
    );

    assert.equal(child.id, 4);
    assert.equal(child.status, "Settled");
    assert.equal(child.dispute_resolution_label, "ReleasePayment");
    assert.equal(child.budget_usdc, "8.00");
    assert.equal(child.evidence_hash, "5f".repeat(32));
  });
});

describe("contract error mapping", () => {
  it("extracts Soroban HostError contract codes", () => {
    const code = extractContractErrorCode(
      new Error('Transaction simulation failed: "HostError: Error(Contract, #1)"'),
    );
    assert.equal(code, 1);

    const mapped = mapStellarError(
      new Error('HostError: Error(Contract, #1)'),
      "fallback",
    );
    assert.equal(mapped.statusCode, 404);
    assert.equal(mapped.code, "CONTRACT_PARENTNOTFOUND");

    const conflict = mapStellarError(
      new Error('HostError: Error(Contract, #11)'),
      "fallback",
    );
    assert.equal(conflict.statusCode, 409);

    const insufficientEscrow = mapStellarError(
      new Error('HostError: Error(Contract, #16)'),
      "fallback",
    );
    assert.equal(insufficientEscrow.statusCode, 409);
    assert.equal(insufficientEscrow.code, "CONTRACT_INSUFFICIENTESCROW");
  });
});
