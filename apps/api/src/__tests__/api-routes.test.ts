import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../server.js";

const app = await buildApp({ logger: false });

after(async () => {
  await app.close();
});

describe("REST API surface & security checks", () => {
  it("returns healthy response from /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    const body = res.json();
    const healthy = !body.database.configured || body.database.connected;
    assert.equal(res.statusCode, healthy ? 200 : 503);
    assert.equal(body.status, healthy ? "ok" : "degraded");
    assert.equal(body.service, "aureon-api");
  });

  it("exposes deployed contract metadata at /api/contract", async () => {
    const res = await app.inject({ method: "GET", url: "/api/contract" });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.success, true);
    assert.equal(
      body.data.contractId,
      "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH",
    );
    assert.equal(body.data.methods.length, 14);
  });

  it("validates invalid parent/child IDs with 400", async () => {
    const pRes = await app.inject({ method: "GET", url: "/api/parents/not-a-number" });
    assert.equal(pRes.statusCode, 400);
    assert.equal(pRes.json().success, false);
    assert.equal(pRes.json().error.code, "VALIDATION_ERROR");

    const cRes = await app.inject({ method: "GET", url: "/api/children/-5" });
    assert.equal(cRes.statusCode, 400);
  });

  it("requires authentication on mutating agent registration route", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/agents",
      payload: {
        name: "Unauthorized Agent",
        walletAddress: "GCQLIV2IRXOYH63BFJ4PPPWH4HDNS446WXL7RVDQ5JBE6XYDEV33G5YQ",
        role: "provider",
      },
    });
    assert.equal(res.statusCode, 401);
  });

  it("serves MCP tools list and A2A agent card", async () => {
    const mcpRes = await app.inject({ method: "GET", url: "/api/mcp/tools" });
    assert.equal(mcpRes.statusCode, 200);
    const tools = mcpRes.json().data.tools as Array<{ name: string }>;
    assert.ok(tools.some((t) => t.name === "get_order"));
    assert.ok(tools.some((t) => t.name === "check_budget"));

    const a2aRes = await app.inject({ method: "GET", url: "/.well-known/agent.json" });
    assert.equal(a2aRes.statusCode, 200);
    assert.equal(a2aRes.json().network.contractId, "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH");
  });

  it("returns 404 envelope on unknown routes", async () => {
    const res = await app.inject({ method: "GET", url: "/api/does-not-exist" });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().success, false);
    assert.equal(res.json().error.code, "ROUTE_NOT_FOUND");
  });
});
