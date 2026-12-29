import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { buildApp } from "../application.js";
import { signSessionToken } from "../services/auth.js";
import {
  assertChildParticipant,
  assertParentOwner,
  isChildParticipant,
} from "../services/orderAccess.js";
import type { ChildOrder, ParentOrder } from "../blockchain/types.js";

const app = await buildApp({ logger: false });

after(async () => {
  await app.close();
});

function fakeParent(overrides: Partial<ParentOrder> = {}): ParentOrder {
  const owner = Keypair.random().publicKey();
  const approver = Keypair.random().publicKey();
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
    token_address: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    total_budget_usdc: "10.00",
    funded_amount_usdc: "10.00",
    allocated_budget_usdc: "0.00",
    settled_amount_usdc: "0.00",
    refunded_amount_usdc: "0.00",
    remaining_escrow_usdc: "10.00",
    unallocated_budget_usdc: "10.00",
    asset_code: "USDC",
    asset_token_address: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    explorer_url:
      "https://stellar.expert/explorer/testnet/contract/CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH",
    source: "stellar-soroban",
    ...overrides,
  };
}

function fakeChild(overrides: Partial<ChildOrder> = {}): ChildOrder {
  return {
    id: 1,
    parent_id: 1,
    provider: Keypair.random().publicKey(),
    budget: "50000000",
    budget_usdc: "5.00",
    status: "Created",
    evidence_hash: null,
    submission_count: 0,
    rejection_reason: null,
    settled_amount: "0",
    settled_amount_usdc: "0.00",
    dispute_reason: null,
    dispute_resolution: null,
    dispute_resolution_label: null,
    asset_code: "USDC",
    asset_token_address: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    explorer_url:
      "https://stellar.expert/explorer/testnet/contract/CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH",
    source: "stellar-soroban",
    ...overrides,
  };
}

describe("Account order access control helpers", () => {
  it("only permits the parent owner to access a parent order", () => {
    const parent = fakeParent();
    const attacker = Keypair.random().publicKey();
    assert.doesNotThrow(() => assertParentOwner(parent, parent.owner));
    assert.throws(() => assertParentOwner(parent, attacker), { code: "FORBIDDEN" });
    assert.throws(() => assertParentOwner(parent, parent.approver), { code: "FORBIDDEN" });
  });

  it("blocks unrelated accounts but preserves role participants on child orders", () => {
    const parent = fakeParent();
    const child = fakeChild({ parent_id: parent.id });
    const attacker = Keypair.random().publicKey();

    assert.equal(isChildParticipant(child, parent, parent.owner), true);
    assert.equal(isChildParticipant(child, parent, parent.approver), true);
    assert.equal(isChildParticipant(child, parent, child.provider), true);
    assert.equal(isChildParticipant(child, parent, attacker), false);

    assert.doesNotThrow(() => assertChildParticipant(child, parent, parent.owner));
    assert.doesNotThrow(() => assertChildParticipant(child, parent, parent.approver));
    assert.doesNotThrow(() => assertChildParticipant(child, parent, child.provider));
    assert.throws(() => assertChildParticipant(child, parent, attacker), {
      code: "FORBIDDEN",
    });
  });
});

describe("Private order API authentication", () => {
  const protectedGets = [
    "/api/overview",
    "/api/parents",
    "/api/parents/1",
    "/api/parents/1/activity",
    "/api/children",
    "/api/children/1",
    "/api/agreements",
    "/api/agreements/child/1",
    "/api/disputes",
    "/api/disputes/enhanced",
    "/api/disputes/1",
    "/api/verifications/status",
    "/api/verifications/child/1",
    "/api/deadlines",
    "/api/evidence",
    "/api/evidence/child/1",
    "/api/transactions",
    "/api/agents",
    "/api/a2a/tasks",
  ];

  it("rejects unauthenticated reads of account and order data", async () => {
    for (const url of protectedGets) {
      const res = await app.inject({ method: "GET", url });
      assert.equal(res.statusCode, 401, `GET ${url}`);
      assert.equal(res.json().error.code, "UNAUTHORIZED", `GET ${url}`);
    }
  });

  it("rejects unauthenticated settlement preparation", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/children/1/settle",
      payload: { sourceAccount: Keypair.random().publicKey() },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error.code, "UNAUTHORIZED");
  });

  it("rejects cross-account owner query parameter tampering", async () => {
    const caller = Keypair.random().publicKey();
    const victim = Keypair.random().publicKey();
    const { token } = signSessionToken(caller);
    const res = await app.inject({
      method: "GET",
      url: `/api/parents?owner=${victim}`,
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "FORBIDDEN");
  });

  it("rejects inspecting another wallet's transaction history", async () => {
    const caller = Keypair.random().publicKey();
    const victim = Keypair.random().publicKey();
    const { token } = signSessionToken(caller);
    const res = await app.inject({
      method: "GET",
      url: `/api/transactions/account/${victim}`,
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "FORBIDDEN");
  });

  it("blocks cross-account order modification before any chain interaction", async () => {
    const caller = Keypair.random().publicKey();
    const victim = Keypair.random().publicKey();
    const { token } = signSessionToken(caller);
    const headers = { authorization: `Bearer ${token}` };

    const attempts: Array<{ url: string; payload: Record<string, unknown> }> = [
      {
        url: "/api/parents/1/fund",
        payload: { sourceAccount: victim, assetCode: "XLM" },
      },
      { url: "/api/parents/1/refund", payload: { sourceAccount: victim } },
      { url: "/api/parents/1/close", payload: { sourceAccount: victim } },
      {
        url: "/api/children",
        payload: {
          parentId: 1,
          sourceAccount: victim,
          provider: caller,
          budgetUsdc: "1",
        },
      },
      {
        url: "/api/children/1/submit",
        payload: { sourceAccount: victim, evidenceHash: "a".repeat(64) },
      },
      { url: "/api/children/1/accept", payload: { sourceAccount: victim } },
      {
        url: "/api/children/1/reject",
        payload: { sourceAccount: victim, reason: "forged rejection" },
      },
      { url: "/api/children/1/cancel", payload: { sourceAccount: victim } },
      { url: "/api/children/1/settle", payload: { sourceAccount: victim } },
    ];

    for (const attempt of attempts) {
      const res = await app.inject({
        method: "POST",
        url: attempt.url,
        headers,
        payload: attempt.payload,
      });
      assert.equal(res.statusCode, 403, `POST ${attempt.url}`);
      assert.equal(res.json().error.code, "FORBIDDEN", `POST ${attempt.url}`);
    }
  });

  it("rejects inspecting another wallet's agent activity and reputation", async () => {
    const caller = Keypair.random().publicKey();
    const victim = Keypair.random().publicKey();
    const { token } = signSessionToken(caller);
    const headers = { authorization: `Bearer ${token}` };
    const activity = await app.inject({
      method: "GET",
      url: `/api/agents/${victim}/activity`,
      headers,
    });
    assert.equal(activity.statusCode, 403);
    const reputation = await app.inject({
      method: "GET",
      url: `/api/reputation/${victim}`,
      headers,
    });
    assert.equal(reputation.statusCode, 403);
  });
});
