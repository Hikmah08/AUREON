import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CIRCLE_TESTNET_USDC_CONTRACT_ID,
  FRIENDBOT_URL,
  buildFriendbotUrl,
  classifyFriendbotFailure,
  isCircleTestnetUsdcContract,
  isValidStellarPublicKey,
  requestFriendbotFunding,
} from "../lib/testnetFunding.ts";

const VALID_ADDRESS = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe("Testnet funding helpers", () => {
  it("builds official Friendbot URLs for valid Stellar public keys", () => {
    assert.equal(FRIENDBOT_URL, "https://friendbot.stellar.org/");
    assert.equal(
      buildFriendbotUrl(VALID_ADDRESS),
      `https://friendbot.stellar.org/?addr=${VALID_ADDRESS}`,
    );
    assert.equal(isValidStellarPublicKey(VALID_ADDRESS), true);
    assert.equal(isValidStellarPublicKey("not-a-stellar-address"), false);
  });

  it("identifies the verified Circle Testnet USDC contract only", () => {
    assert.equal(isCircleTestnetUsdcContract(CIRCLE_TESTNET_USDC_CONTRACT_ID), true);
    assert.equal(
      isCircleTestnetUsdcContract("CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
      false,
    );
  });

  it("classifies Friendbot already-funded, rate-limit and generic failures", () => {
    assert.deepEqual(
      classifyFriendbotFailure(400, { detail: "account already funded to starting balance" }),
      {
        status: "already-funded",
        detail: "account already funded to starting balance",
      },
    );
    assert.equal(
      classifyFriendbotFailure(400, { detail: "op_already_exists" }).status,
      "already-funded",
    );

    const rateLimited = classifyFriendbotFailure(429, null);
    assert.equal(rateLimited.status, "error");
    assert.match(rateLimited.message, /rate limiting/i);

    const serverError = classifyFriendbotFailure(500, { detail: "boom" });
    assert.equal(serverError.status, "error");
    assert.match(serverError.message, /boom/);

    const emptyError = classifyFriendbotFailure(400, null);
    assert.equal(emptyError.status, "error");
    assert.match(emptyError.message, /HTTP 400/);
  });

  it("requests Friendbot funding for a valid address and parses the transaction hash", async () => {
    let calledUrl = "";
    let calledMethod: string | undefined;
    const fetcher = (async (input: string, init?: RequestInit) => {
      calledUrl = input;
      calledMethod = init?.method;
      return jsonResponse(200, { hash: "a".repeat(64), ledger: 12345 });
    }) as typeof fetch;

    const outcome = await requestFriendbotFunding(VALID_ADDRESS, { fetcher });

    assert.equal(calledUrl, buildFriendbotUrl(VALID_ADDRESS));
    assert.equal(calledMethod, "GET");
    assert.deepEqual(outcome, {
      status: "success",
      hash: "a".repeat(64),
      ledger: 12345,
    });
  });

  it("maps Friendbot's already-funded response without throwing", async () => {
    const fetcher = (async () =>
      jsonResponse(400, {
        detail: "account already funded to starting balance",
      })) as typeof fetch;

    const outcome = await requestFriendbotFunding(VALID_ADDRESS, { fetcher });
    assert.equal(outcome.status, "already-funded");
  });

  it("rejects invalid addresses before contacting Friendbot", async () => {
    let calls = 0;
    const fetcher = (async () => {
      calls += 1;
      return jsonResponse(200, {});
    }) as typeof fetch;

    const outcome = await requestFriendbotFunding("GBAD", { fetcher });
    assert.equal(outcome.status, "error");
    assert.match(outcome.message, /valid Stellar public address/i);
    assert.equal(calls, 0);
  });

  it("returns a friendly error when Friendbot is unreachable", async () => {
    const fetcher = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;

    const outcome = await requestFriendbotFunding(VALID_ADDRESS, { fetcher });
    assert.equal(outcome.status, "error");
    assert.match(outcome.message, /Could not reach Friendbot/i);
  });

  it("times out a hanging Friendbot request", async () => {
    const fetcher = ((_input: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
        });
      })) as typeof fetch;

    const outcome = await requestFriendbotFunding(VALID_ADDRESS, {
      fetcher,
      timeoutMs: 5,
    });
    assert.equal(outcome.status, "error");
    assert.match(outcome.message, /did not respond in time/i);
  });
});
