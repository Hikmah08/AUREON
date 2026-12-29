import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { buildApp } from "../application.js";
import { resetConfigCache } from "../config/env.js";
import {
  getOpenTaskRecord,
  resetTaskMemoryStore,
  saveOpenTaskRecord,
  saveTaskApplicationRecord,
} from "../db/taskStore.js";
import { signSessionToken } from "../services/auth.js";
import {
  acceptTaskApplication,
  applyToOpenTask,
  cancelOpenTask,
  createOpenTask,
  linkTaskChildOrder,
  type CreateOpenTaskInput,
} from "../services/tasks.js";
import type { ChildOrder, ParentOrder } from "../blockchain/types.js";

const previousDatabaseUrl = process.env.DATABASE_URL;
delete process.env.DATABASE_URL;
resetConfigCache();

const app = await buildApp({ logger: false });

const founder = Keypair.random().publicKey();
const provider = Keypair.random().publicKey();
const otherProvider = Keypair.random().publicKey();
const founderToken = signSessionToken(founder).token;
const providerToken = signSessionToken(provider).token;
const otherProviderToken = signSessionToken(otherProvider).token;

const PARENT_ID = 999_001;

const fakeParent: ParentOrder = {
  id: PARENT_ID,
  owner: founder,
  approver: founder,
  total_budget: "10000000000",
  funded_amount: "10000000000",
  allocated_budget: "0",
  settled_amount: "0",
  refunded_amount: "0",
  unallocated_budget: "10000000000",
  remaining_escrow: "10000000000",
  open_child_count: 0,
  status: "Active",
  token_address: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  asset_code: "USDC",
  asset_token_address: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  total_budget_usdc: "1000.00",
  funded_amount_usdc: "1000.00",
  allocated_budget_usdc: "0.00",
  settled_amount_usdc: "0.00",
  refunded_amount_usdc: "0.00",
  remaining_escrow_usdc: "1000.00",
  unallocated_budget_usdc: "1000.00",
  explorer_url: "https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  source: "stellar-soroban",
};

const parentLoader = async () => fakeParent;

function taskPayload(overrides: Partial<CreateOpenTaskInput> = {}): CreateOpenTaskInput {
  return {
    parentOnchainId: PARENT_ID,
    title: "Build a verification report",
    description:
      "Produce a structured verification report with reproducible test evidence for the AUREON workflow.",
    deliverables: ["Final report", "Supporting evidence bundle"],
    acceptanceCriteria: [
      {
        criterionKey: "report_complete",
        title: "Report covers all required sections",
        description: "Every required section is present and supported by evidence.",
        required: true,
      },
    ],
    budgetUsdc: "100",
    submissionDeadline: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    verificationCategory: "research_analysis",
    ...overrides,
  };
}

async function createTask(overrides: Partial<CreateOpenTaskInput> = {}) {
  return createOpenTask(taskPayload(overrides), founder, parentLoader);
}

function fakeChild(overrides: Partial<ChildOrder> = {}): ChildOrder {
  return {
    id: 501,
    parent_id: PARENT_ID,
    provider,
    budget: "1000000000",
    budget_usdc: "100.00",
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
      "https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    source: "stellar-soroban",
    ...overrides,
  };
}

before(() => {
  resetTaskMemoryStore();
});

after(async () => {
  await app.close();
  resetTaskMemoryStore();
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousDatabaseUrl;
  resetConfigCache();
});

describe("Explore Tasks backend", () => {
  it("only lets the parent owner publish a task within funded unallocated escrow", async () => {
    const wrongOwner = Keypair.random().publicKey();

    await assert.rejects(
      () => createOpenTask(taskPayload(), wrongOwner, parentLoader),
      /Only the owner of the parent order/i,
    );

    await assert.rejects(
      () => createTask({ budgetUsdc: "1001" }),
      /unallocated escrow/i,
    );

    const created = await createTask({ title: "Owned task", budgetUsdc: "25" });
    assert.equal(created.founderAddress, founder);
    assert.equal(created.approverAddress, founder);
    assert.equal(created.parentOnchainId, PARENT_ID);
    assert.equal(created.status, "open");
    assert.equal(created.budgetUsdc, "25.00");
    assert.equal(created.verificationCategory, "research_analysis");
  });

  it("requires authentication for mutating task routes", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: taskPayload(),
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error.code, "UNAUTHORIZED");

    const childOrder = await app.inject({
      method: "POST",
      url: "/api/tasks/11111111-1111-4111-8111-111111111111/child-order",
      payload: { childOnchainId: 5 },
    });
    assert.equal(childOrder.statusCode, 401);
    assert.equal(childOrder.json().error.code, "UNAUTHORIZED");

    const invalidChildOrder = await app.inject({
      method: "POST",
      url: "/api/tasks/11111111-1111-4111-8111-111111111111/child-order",
      headers: { authorization: `Bearer ${founderToken}` },
      payload: { childOnchainId: 0 },
    });
    assert.equal(invalidChildOrder.statusCode, 400);
    assert.equal(invalidChildOrder.json().error.code, "VALIDATION_ERROR");
  });

  it("supports discovery, exclusion rules, application and founder acceptance", async () => {
    resetTaskMemoryStore();
    const task = await createTask();

    const anonymousList = await app.inject({ method: "GET", url: "/api/tasks" });
    assert.equal(anonymousList.statusCode, 200);
    assert.equal(anonymousList.json().data.length, 1);
    assert.equal(anonymousList.json().data[0].title, "Build a verification report");

    const founderList = await app.inject({
      method: "GET",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${founderToken}` },
    });
    assert.equal(founderList.statusCode, 200);
    assert.equal(founderList.json().data.length, 0);

    const providerList = await app.inject({
      method: "GET",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${providerToken}` },
    });
    assert.equal(providerList.statusCode, 200);
    assert.equal(providerList.json().data.length, 1);
    assert.equal(providerList.json().data[0].viewerApplication, null);

    const searchMiss = await app.inject({
      method: "GET",
      url: "/api/tasks?search=astrophysics",
    });
    assert.equal(searchMiss.json().data.length, 0);

    const filtered = await app.inject({
      method: "GET",
      url: "/api/tasks?category=research_analysis&sort=budget_high",
    });
    assert.equal(filtered.json().data.length, 1);

    const detailAsProvider = await app.inject({
      method: "GET",
      url: `/api/tasks/${task.id}`,
      headers: { authorization: `Bearer ${providerToken}` },
    });
    assert.equal(detailAsProvider.statusCode, 200);
    assert.equal(detailAsProvider.json().data.canApply, true);
    assert.equal(detailAsProvider.json().data.applications, undefined);
    assert.equal(detailAsProvider.json().data.parentOnchainId, undefined);
    assert.equal(detailAsProvider.json().data.approverAddress, undefined);

    const selfApply = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications`,
      headers: { authorization: `Bearer ${founderToken}` },
      payload: { message: "Applying to my own task must fail." },
    });
    assert.equal(selfApply.statusCode, 403);

    const apply = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications`,
      headers: { authorization: `Bearer ${providerToken}` },
      payload: { message: "I can deliver this research task with full evidence." },
    });
    assert.equal(apply.statusCode, 201);
    const applicationId = apply.json().data.id as string;

    const duplicateApply = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications`,
      headers: { authorization: `Bearer ${providerToken}` },
      payload: { message: "Trying again must be rejected." },
    });
    assert.equal(duplicateApply.statusCode, 409);

    const otherApply = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications`,
      headers: { authorization: `Bearer ${otherProviderToken}` },
      payload: { message: "Second provider also wants to take this task." },
    });
    assert.equal(otherApply.statusCode, 201);

    const detailAsFounder = await app.inject({
      method: "GET",
      url: `/api/tasks/${task.id}`,
      headers: { authorization: `Bearer ${founderToken}` },
    });
    assert.equal(detailAsFounder.statusCode, 200);
    assert.equal(detailAsFounder.json().data.isOwner, true);
    assert.equal(detailAsFounder.json().data.applications.length, 2);
    assert.equal(detailAsFounder.json().data.parentOnchainId, PARENT_ID);
    assert.equal(detailAsFounder.json().data.approverAddress, founder);

    const unauthorizedAccept = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications/${applicationId}/accept`,
      headers: { authorization: `Bearer ${providerToken}` },
    });
    assert.equal(unauthorizedAccept.statusCode, 403);

    const accept = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications/${applicationId}/accept`,
      headers: { authorization: `Bearer ${founderToken}` },
    });
    assert.equal(accept.statusCode, 200);
    assert.equal(accept.json().data.status, "assigned");
    assert.equal(accept.json().data.assignedProviderAddress, provider);
    const statuses = new Map(
      (accept.json().data.applications as Array<{ providerAddress: string; status: string }>).map(
        (app) => [app.providerAddress, app.status],
      ),
    );
    assert.equal(statuses.get(provider), "accepted");
    assert.equal(statuses.get(otherProvider), "rejected");

    const listAfterAssign = await app.inject({
      method: "GET",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${providerToken}` },
    });
    assert.equal(listAfterAssign.json().data.length, 0);

    const myTasks = await app.inject({
      method: "GET",
      url: "/api/tasks/mine",
      headers: { authorization: `Bearer ${founderToken}` },
    });
    assert.equal(myTasks.statusCode, 200);
    assert.equal(myTasks.json().data.length, 1);
    assert.equal(myTasks.json().data[0].status, "assigned");
    assert.equal(myTasks.json().data[0].applications.length, 2);

    const myApplications = await app.inject({
      method: "GET",
      url: "/api/tasks/applications/mine",
      headers: { authorization: `Bearer ${providerToken}` },
    });
    assert.equal(myApplications.statusCode, 200);
    assert.equal(myApplications.json().data.length, 1);
    assert.equal(myApplications.json().data[0].status, "accepted");
    assert.equal(myApplications.json().data[0].task.id, task.id);
  });

  it("supports rejecting applications and cancelling open tasks", async () => {
    resetTaskMemoryStore();
    const task = await createTask({ title: "Task to reject and cancel" });

    const apply = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications`,
      headers: { authorization: `Bearer ${providerToken}` },
      payload: { message: "I am interested in this task." },
    });
    assert.equal(apply.statusCode, 201);
    const applicationId = apply.json().data.id as string;

    const reject = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications/${applicationId}/reject`,
      headers: { authorization: `Bearer ${founderToken}` },
    });
    assert.equal(reject.statusCode, 200);
    assert.equal(reject.json().data.status, "open");
    assert.equal(reject.json().data.applications[0].status, "rejected");

    const list = await app.inject({
      method: "GET",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${providerToken}` },
    });
    assert.equal(list.json().data.length, 1);

    const cancel = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/cancel`,
      headers: { authorization: `Bearer ${founderToken}` },
    });
    assert.equal(cancel.statusCode, 200);
    assert.equal(cancel.json().data.status, "cancelled");

    const listAfterCancel = await app.inject({
      method: "GET",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${providerToken}` },
    });
    assert.equal(listAfterCancel.json().data.length, 0);
  });

  it("excludes expired, completed and cancelled tasks from discovery", async () => {
    resetTaskMemoryStore();
    const base = await createTask({ title: "Reference task" });
    const now = new Date().toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();

    await saveOpenTaskRecord({
      ...base,
      id: crypto.randomUUID(),
      title: "Expired open task",
      submissionDeadline: past,
      createdAt: now,
      updatedAt: now,
    });
    await saveOpenTaskRecord({
      ...base,
      id: crypto.randomUUID(),
      title: "Completed task",
      status: "completed",
      createdAt: now,
      updatedAt: now,
    });
    await saveOpenTaskRecord({
      ...base,
      id: crypto.randomUUID(),
      title: "Cancelled task",
      status: "cancelled",
      createdAt: now,
      updatedAt: now,
    });

    const res = await app.inject({
      method: "GET",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${providerToken}` },
    });
    assert.equal(res.statusCode, 200);
    const titles = (res.json().data as Array<{ title: string }>).map((t) => t.title);
    assert.deepEqual(titles, ["Reference task"]);
  });

  it("rejects invalid budgets with validation errors and HTTP 400", async () => {
    resetTaskMemoryStore();

    await assert.rejects(() => createTask({ budgetUsdc: "0" }), /greater than zero/i);
    await assert.rejects(() => createTask({ budgetUsdc: "not-a-number" }), /USDC amount/i);
    await assert.rejects(
      () => createTask({ budgetUsdc: "1.12345678" }),
      /USDC amount/i,
    );
    await assert.rejects(
      () =>
        createOpenTask(
          taskPayload({ budgetUsdc: undefined, budgetStroops: "0" }),
          founder,
          parentLoader,
        ),
      /stroops/i,
    );
    await assert.rejects(
      () =>
        createOpenTask(
          taskPayload({
            budgetUsdc: undefined,
            budgetStroops: "9".repeat(40),
          }),
          founder,
          parentLoader,
        ),
      /stroops/i,
    );

    const invalidUsdc = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${founderToken}` },
      payload: taskPayload({ budgetUsdc: "not-a-number" }),
    });
    assert.equal(invalidUsdc.statusCode, 400);
    assert.equal(invalidUsdc.json().error.code, "VALIDATION_ERROR");

    const bothBudgets = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${founderToken}` },
      payload: {
        ...taskPayload(),
        budgetStroops: "10000000",
      },
    });
    assert.equal(bothBudgets.statusCode, 400);
    assert.equal(bothBudgets.json().error.code, "VALIDATION_ERROR");
  });

  it("rejects applying to and accepting applications on expired tasks", async () => {
    resetTaskMemoryStore();
    const task = await createTask({ title: "Expired task acceptance" });
    const expired = {
      ...task,
      submissionDeadline: new Date(Date.now() - 60_000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveOpenTaskRecord(expired);
    const application = {
      id: crypto.randomUUID(),
      taskId: task.id,
      providerAddress: provider,
      message: "I applied before the task expired and the founder is reviewing late.",
      status: "pending" as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveTaskApplicationRecord(application);

    const apply = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications`,
      headers: { authorization: `Bearer ${otherProviderToken}` },
      payload: { message: "Too late to apply to this expired task." },
    });
    assert.equal(apply.statusCode, 409);
    assert.equal(apply.json().error.code, "CONFLICT");

    const accept = await app.inject({
      method: "POST",
      url: `/api/tasks/${task.id}/applications/${application.id}/accept`,
      headers: { authorization: `Bearer ${founderToken}` },
    });
    assert.equal(accept.statusCode, 409);
    assert.equal(accept.json().error.code, "CONFLICT");
  });

  it("keeps concurrent application acceptance atomic", async () => {
    resetTaskMemoryStore();
    const task = await createTask({ title: "Concurrent acceptance" });
    const first = await applyToOpenTask({
      taskId: task.id,
      providerAddress: provider,
      message: "First provider is ready to deliver this task.",
    });
    const second = await applyToOpenTask({
      taskId: task.id,
      providerAddress: otherProvider,
      message: "Second provider is ready to deliver this task.",
    });

    const results = await Promise.allSettled([
      acceptTaskApplication({
        taskId: task.id,
        applicationId: first.id,
        actorAddress: founder,
      }),
      acceptTaskApplication({
        taskId: task.id,
        applicationId: second.id,
        actorAddress: founder,
      }),
    ]);
    const fulfilled = results.filter((item) => item.status === "fulfilled");
    const rejected = results.filter((item) => item.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);

    const stored = await getOpenTaskRecord(task.id);
    assert.equal(stored?.status, "assigned");
    const ownerView = await app.inject({
      method: "GET",
      url: `/api/tasks/${task.id}`,
      headers: { authorization: `Bearer ${founderToken}` },
    });
    const applications = ownerView.json().data.applications as Array<{
      status: string;
    }>;
    assert.equal(applications.filter((app) => app.status === "accepted").length, 1);
    assert.equal(applications.filter((app) => app.status === "rejected").length, 1);
  });

  it("tracks escrow reservations only for active open and awaiting-child tasks", async () => {
    resetTaskMemoryStore();
    const reference = await createTask({
      title: "Expired reservation reference",
      budgetUsdc: "1000",
    });
    resetTaskMemoryStore();
    const now = new Date().toISOString();
    await saveOpenTaskRecord({
      ...reference,
      id: crypto.randomUUID(),
      title: "Expired listing that must not reserve escrow",
      submissionDeadline: new Date(Date.now() - 60_000).toISOString(),
      createdAt: now,
      updatedAt: now,
    });

    const freed = await createTask({
      title: "Task using budget after expiry",
      budgetUsdc: "1000",
    });
    await assert.rejects(
      () => createTask({ title: "Overcommitted task", budgetUsdc: "1" }),
      /unallocated escrow/i,
    );

    resetTaskMemoryStore();
    const acceptedPendingChild = await createTask({
      title: "Accepted awaiting child",
      budgetUsdc: "900",
    });
    const application = await applyToOpenTask({
      taskId: acceptedPendingChild.id,
      providerAddress: provider,
      message: "I am available to start as soon as the child order exists.",
    });
    await acceptTaskApplication({
      taskId: acceptedPendingChild.id,
      applicationId: application.id,
      actorAddress: founder,
    });
    await assert.rejects(
      () => createTask({ title: "Cannot double-book unlinked escrow", budgetUsdc: "200" }),
      /unallocated escrow/i,
    );

    await assert.rejects(
      () =>
        linkTaskChildOrder(
          {
            taskId: acceptedPendingChild.id,
            childOnchainId: 501,
            actorAddress: founder,
          },
          async () => fakeChild({ provider: otherProvider }),
        ),
      /provider does not match/i,
    );
    await assert.rejects(
      () =>
        linkTaskChildOrder(
          {
            taskId: acceptedPendingChild.id,
            childOnchainId: 501,
            actorAddress: founder,
          },
          async () => fakeChild({ parent_id: PARENT_ID + 1 }),
        ),
      /Parent Order/i,
    );
    await assert.rejects(
      () =>
        linkTaskChildOrder(
          {
            taskId: acceptedPendingChild.id,
            childOnchainId: 501,
            actorAddress: founder,
          },
          async () => fakeChild({ budget: "8000000000", budget_usdc: "800.00" }),
        ),
      /budget does not match/i,
    );

    const linked = await linkTaskChildOrder(
      {
        taskId: acceptedPendingChild.id,
        childOnchainId: 501,
        actorAddress: founder,
      },
      async () => fakeChild({ budget: "9000000000", budget_usdc: "900.00" }),
    );
    assert.equal(linked.assignedChildOnchainId, 501);
    assert.equal(linked.status, "assigned");

    await createTask({ title: "Escrow now allocated on-chain", budgetUsdc: "200" });

    const completed = await linkTaskChildOrder(
      {
        taskId: acceptedPendingChild.id,
        childOnchainId: 501,
        actorAddress: founder,
      },
      async () =>
        fakeChild({
          budget: "9000000000",
          budget_usdc: "900.00",
          status: "Settled",
          settled_amount: "9000000000",
          settled_amount_usdc: "900.00",
        }),
    );
    assert.equal(completed.status, "completed");
    assert.ok(freed.id);

    resetTaskMemoryStore();
    const pendingCancel = await createTask({ title: "Cancel pending application" });
    await applyToOpenTask({
      taskId: pendingCancel.id,
      providerAddress: provider,
      message: "I want to work on this task before it is cancelled.",
    });
    const cancelled = await cancelOpenTask({
      taskId: pendingCancel.id,
      actorAddress: founder,
    });
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.applications?.[0]?.status, "cancelled");
    await createTask({
      title: "Full budget available after marketplace cancellation",
      budgetUsdc: "1000",
    });
  });
});
