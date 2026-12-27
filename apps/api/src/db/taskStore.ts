import type { PoolClient } from "pg";
import { dbQuery, withTransaction } from "./pool.js";
import { appendAuditEvent, canUsePostgres } from "./workflowStore.js";
import { formatStroopsToUsdc } from "../utils/money.js";
import {
  DEFAULT_ASSET_CODE,
  DEFAULT_USDC_CONTRACT_ID,
  DEFAULT_XLM_CONTRACT_ID,
  assetCodeForToken,
  isAssetCode,
} from "../utils/assets.js";
import type { AuditEvent } from "../services/agreementTypes.js";
import type {
  OpenTask,
  OpenTaskStatus,
  TaskApplication,
  TaskApplicationStatus,
} from "../services/taskTypes.js";

interface TaskRow {
  id: string;
  parent_onchain_id: string | number;
  founder_address: string;
  approver_address: string;
  title: string;
  description: string;
  deliverables: unknown;
  acceptance_criteria: unknown;
  budget_stroops: string | number;
  payment_asset: string;
  asset_code: string;
  submission_deadline: string | Date;
  review_period_hours: string | number;
  revision_allowance: string | number;
  revision_window_hours: string | number;
  verification_category: string;
  status: string;
  assigned_provider_address: string | null;
  assigned_child_onchain_id: string | number | null;
  created_at: string | Date;
  updated_at: string | Date;
}

interface ApplicationRow {
  id: string;
  task_id: string;
  provider_address: string;
  message: string;
  status: string;
  created_at: string | Date;
  updated_at: string | Date;
}

let memoryTasks: OpenTask[] = [];
let memoryApplications: TaskApplication[] = [];
let memoryLock: Promise<void> = Promise.resolve();

const SAVE_TASK_SQL = `INSERT INTO open_tasks (
  id, parent_onchain_id, founder_address, approver_address, title, description,
  deliverables, acceptance_criteria, budget_stroops, payment_asset, asset_code,
  submission_deadline, review_period_hours, revision_allowance, revision_window_hours,
  verification_category, status, assigned_provider_address, assigned_child_onchain_id,
  created_at, updated_at
) VALUES (
  $1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21
)
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  deliverables = EXCLUDED.deliverables,
  acceptance_criteria = EXCLUDED.acceptance_criteria,
  budget_stroops = EXCLUDED.budget_stroops,
  payment_asset = EXCLUDED.payment_asset,
  asset_code = EXCLUDED.asset_code,
  submission_deadline = EXCLUDED.submission_deadline,
  review_period_hours = EXCLUDED.review_period_hours,
  revision_allowance = EXCLUDED.revision_allowance,
  revision_window_hours = EXCLUDED.revision_window_hours,
  verification_category = EXCLUDED.verification_category,
  status = EXCLUDED.status,
  assigned_provider_address = EXCLUDED.assigned_provider_address,
  assigned_child_onchain_id = EXCLUDED.assigned_child_onchain_id,
  updated_at = EXCLUDED.updated_at`;

const SAVE_APPLICATION_SQL = `INSERT INTO open_task_applications (
  id, task_id, provider_address, message, status, created_at, updated_at
) VALUES ($1,$2,$3,$4,$5,$6,$7)
ON CONFLICT (id) DO UPDATE SET
  message = EXCLUDED.message,
  status = EXCLUDED.status,
  updated_at = EXCLUDED.updated_at`;

function taskParams(task: OpenTask): unknown[] {
  return [
    task.id,
    task.parentOnchainId,
    task.founderAddress,
    task.approverAddress,
    task.title,
    task.description,
    JSON.stringify(task.deliverables),
    JSON.stringify(task.acceptanceCriteria),
    task.budgetStroops,
    task.paymentAsset,
    task.assetCode,
    task.submissionDeadline,
    task.reviewPeriodHours,
    task.revisionAllowance,
    task.revisionWindowHours,
    task.verificationCategory,
    task.status,
    task.assignedProviderAddress,
    task.assignedChildOnchainId,
    task.createdAt,
    task.updatedAt,
  ];
}

function applicationParams(application: TaskApplication): unknown[] {
  return [
    application.id,
    application.taskId,
    application.providerAddress,
    application.message,
    application.status,
    application.createdAt,
    application.updatedAt,
  ];
}

function upsertMemoryTask(task: OpenTask): void {
  const idx = memoryTasks.findIndex((item) => item.id === task.id);
  if (idx >= 0) memoryTasks[idx] = task;
  else memoryTasks.unshift(task);
}

function upsertMemoryApplication(application: TaskApplication): void {
  const idx = memoryApplications.findIndex((item) => item.id === application.id);
  if (idx >= 0) memoryApplications[idx] = application;
  else memoryApplications.unshift(application);
}

async function withMemoryStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  const previous = memoryLock;
  let release!: () => void;
  memoryLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}

export function resetTaskMemoryStore(): void {
  memoryTasks = [];
  memoryApplications = [];
}

function mapTaskRow(row: TaskRow): OpenTask {
  return {
    id: String(row.id),
    parentOnchainId: Number(row.parent_onchain_id),
    founderAddress: String(row.founder_address),
    approverAddress: String(row.approver_address),
    title: String(row.title),
    description: String(row.description),
    deliverables: Array.isArray(row.deliverables)
      ? (row.deliverables as string[])
      : [],
    acceptanceCriteria: Array.isArray(row.acceptance_criteria)
      ? (row.acceptance_criteria as OpenTask["acceptanceCriteria"])
      : [],
    budgetStroops: String(row.budget_stroops),
    budgetUsdc: formatStroopsToUsdc(String(row.budget_stroops)),
    assetCode: isAssetCode(row.asset_code)
      ? row.asset_code
      : assetCodeForToken(
            String(row.payment_asset),
            DEFAULT_USDC_CONTRACT_ID,
            DEFAULT_XLM_CONTRACT_ID,
          ) ?? DEFAULT_ASSET_CODE,
    paymentAsset: String(row.payment_asset),
    submissionDeadline: new Date(row.submission_deadline as string).toISOString(),
    reviewPeriodHours: Number(row.review_period_hours),
    revisionAllowance: Number(row.revision_allowance),
    revisionWindowHours: Number(row.revision_window_hours),
    verificationCategory: row.verification_category as OpenTask["verificationCategory"],
    status: row.status as OpenTaskStatus,
    assignedProviderAddress: row.assigned_provider_address
      ? String(row.assigned_provider_address)
      : null,
    assignedChildOnchainId:
      row.assigned_child_onchain_id !== null &&
      row.assigned_child_onchain_id !== undefined
        ? Number(row.assigned_child_onchain_id)
        : null,
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

function mapApplicationRow(row: ApplicationRow): TaskApplication {
  return {
    id: String(row.id),
    taskId: String(row.task_id),
    providerAddress: String(row.provider_address),
    message: String(row.message),
    status: row.status as TaskApplicationStatus,
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

export async function saveOpenTaskRecord(task: OpenTask): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(SAVE_TASK_SQL, taskParams(task));
    return;
  }
  await withMemoryStoreLock(async () => {
    upsertMemoryTask(task);
  });
}

export async function getOpenTaskRecord(id: string): Promise<OpenTask | null> {
  if (await canUsePostgres()) {
    const res = await dbQuery<TaskRow>(
      `SELECT * FROM open_tasks WHERE id = $1`,
      [id],
    );
    return res.rows[0] ? mapTaskRow(res.rows[0]) : null;
  }
  return memoryTasks.find((item) => item.id === id) ?? null;
}

export async function listOpenTaskRecords(filters?: {
  status?: OpenTaskStatus;
  founderAddress?: string;
  parentOnchainId?: number;
}): Promise<OpenTask[]> {
  if (await canUsePostgres()) {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (filters?.status) {
      params.push(filters.status);
      conditions.push(`status = $${params.length}`);
    }
    if (filters?.founderAddress) {
      params.push(filters.founderAddress);
      conditions.push(`founder_address = $${params.length}`);
    }
    if (filters?.parentOnchainId !== undefined) {
      params.push(filters.parentOnchainId);
      conditions.push(`parent_onchain_id = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const res = await dbQuery<TaskRow>(
      `SELECT * FROM open_tasks ${where} ORDER BY created_at DESC LIMIT 200`,
      params,
    );
    return res.rows.map(mapTaskRow);
  }
  return memoryTasks.filter(
    (item) =>
      (!filters?.status || item.status === filters.status) &&
      (!filters?.founderAddress || item.founderAddress === filters.founderAddress) &&
      (filters?.parentOnchainId === undefined ||
        item.parentOnchainId === filters.parentOnchainId),
  );
}

export async function saveTaskApplicationRecord(application: TaskApplication): Promise<void> {
  if (await canUsePostgres()) {
    await dbQuery(SAVE_APPLICATION_SQL, applicationParams(application));
    return;
  }
  await withMemoryStoreLock(async () => {
    upsertMemoryApplication(application);
  });
}

export async function getTaskApplicationRecord(id: string): Promise<TaskApplication | null> {
  if (await canUsePostgres()) {
    const res = await dbQuery<ApplicationRow>(
      `SELECT * FROM open_task_applications WHERE id = $1`,
      [id],
    );
    return res.rows[0] ? mapApplicationRow(res.rows[0]) : null;
  }
  return memoryApplications.find((item) => item.id === id) ?? null;
}

export async function listTaskApplicationRecords(filters?: {
  taskId?: string;
  providerAddress?: string;
}): Promise<TaskApplication[]> {
  if (await canUsePostgres()) {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (filters?.taskId) {
      params.push(filters.taskId);
      conditions.push(`task_id = $${params.length}`);
    }
    if (filters?.providerAddress) {
      params.push(filters.providerAddress);
      conditions.push(`provider_address = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const res = await dbQuery<ApplicationRow>(
      `SELECT * FROM open_task_applications ${where} ORDER BY created_at DESC LIMIT 500`,
      params,
    );
    return res.rows.map(mapApplicationRow);
  }
  return memoryApplications.filter(
    (item) =>
      (!filters?.taskId || item.taskId === filters.taskId) &&
      (!filters?.providerAddress || item.providerAddress === filters.providerAddress),
  );
}

export interface TaskStoreTransaction {
  lockParentReservation(parentOnchainId: number): Promise<void>;
  getReservedBudgetForParent(parentOnchainId: number, nowIso: string): Promise<bigint>;
  getTaskForUpdate(id: string): Promise<OpenTask | null>;
  listApplicationsForUpdate(taskId: string): Promise<TaskApplication[]>;
  findApplicationByTaskAndProvider(
    taskId: string,
    providerAddress: string,
  ): Promise<TaskApplication | null>;
  findTaskByChildOnchainId(
    childOnchainId: number,
    excludeTaskId?: string,
  ): Promise<OpenTask | null>;
  saveTask(task: OpenTask): Promise<void>;
  saveApplication(application: TaskApplication): Promise<void>;
  appendAuditEvent(event: AuditEvent): Promise<void>;
}

function createPostgresTaskTransaction(client: PoolClient): TaskStoreTransaction {
  return {
    async lockParentReservation(parentOnchainId) {
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0::bigint))`,
        [`aureon_open_task_parent:${parentOnchainId}`],
      );
    },
    async getReservedBudgetForParent(parentOnchainId, nowIso) {
      const res = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(budget_stroops), 0)::text AS total
         FROM open_tasks
         WHERE parent_onchain_id = $1
           AND (
             (status = 'open' AND submission_deadline > $2::timestamptz)
             OR (status = 'assigned' AND assigned_child_onchain_id IS NULL)
           )`,
        [parentOnchainId, nowIso],
      );
      const total = String(res.rows[0]?.total ?? "0").split(".")[0] || "0";
      return BigInt(total);
    },
    async getTaskForUpdate(id) {
      const res = await client.query<TaskRow>(
        `SELECT * FROM open_tasks WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] ? mapTaskRow(res.rows[0]) : null;
    },
    async listApplicationsForUpdate(taskId) {
      const res = await client.query<ApplicationRow>(
        `SELECT * FROM open_task_applications
         WHERE task_id = $1
         ORDER BY created_at ASC
         FOR UPDATE`,
        [taskId],
      );
      return res.rows.map(mapApplicationRow);
    },
    async findApplicationByTaskAndProvider(taskId, providerAddress) {
      const res = await client.query<ApplicationRow>(
        `SELECT * FROM open_task_applications
         WHERE task_id = $1 AND provider_address = $2
         LIMIT 1
         FOR UPDATE`,
        [taskId, providerAddress],
      );
      return res.rows[0] ? mapApplicationRow(res.rows[0]) : null;
    },
    async findTaskByChildOnchainId(childOnchainId, excludeTaskId) {
      const res = excludeTaskId
        ? await client.query<TaskRow>(
            `SELECT * FROM open_tasks
             WHERE assigned_child_onchain_id = $1 AND id <> $2
             LIMIT 1`,
            [childOnchainId, excludeTaskId],
          )
        : await client.query<TaskRow>(
            `SELECT * FROM open_tasks
             WHERE assigned_child_onchain_id = $1
             LIMIT 1`,
            [childOnchainId],
          );
      return res.rows[0] ? mapTaskRow(res.rows[0]) : null;
    },
    async saveTask(task) {
      await client.query(SAVE_TASK_SQL, taskParams(task));
    },
    async saveApplication(application) {
      await client.query(SAVE_APPLICATION_SQL, applicationParams(application));
    },
    async appendAuditEvent(event) {
      await appendAuditEvent(event, client);
    },
  };
}

function createMemoryTaskTransaction(): TaskStoreTransaction {
  return {
    async lockParentReservation() {
      // The in-process memory lock already serializes all task transactions.
    },
    async getReservedBudgetForParent(parentOnchainId, nowIso) {
      const now = new Date(nowIso).getTime();
      let total = 0n;
      for (const task of memoryTasks) {
        if (task.parentOnchainId !== parentOnchainId) continue;
        const activeOpen =
          task.status === "open" && new Date(task.submissionDeadline).getTime() > now;
        const awaitingChild =
          task.status === "assigned" && task.assignedChildOnchainId === null;
        if (activeOpen || awaitingChild) {
          total += BigInt(task.budgetStroops);
        }
      }
      return total;
    },
    async getTaskForUpdate(id) {
      const task = memoryTasks.find((item) => item.id === id);
      return task ? { ...task } : null;
    },
    async listApplicationsForUpdate(taskId) {
      return memoryApplications
        .filter((item) => item.taskId === taskId)
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        )
        .map((item) => ({ ...item }));
    },
    async findApplicationByTaskAndProvider(taskId, providerAddress) {
      const application = memoryApplications.find(
        (item) =>
          item.taskId === taskId && item.providerAddress === providerAddress,
      );
      return application ? { ...application } : null;
    },
    async findTaskByChildOnchainId(childOnchainId, excludeTaskId) {
      const task = memoryTasks.find(
        (item) =>
          item.assignedChildOnchainId === childOnchainId &&
          item.id !== excludeTaskId,
      );
      return task ? { ...task } : null;
    },
    async saveTask(task) {
      upsertMemoryTask(task);
    },
    async saveApplication(application) {
      upsertMemoryApplication(application);
    },
    async appendAuditEvent(event) {
      await appendAuditEvent(event);
    },
  };
}

export async function withTaskStoreTransaction<T>(
  fn: (tx: TaskStoreTransaction) => Promise<T>,
): Promise<T> {
  if (await canUsePostgres()) {
    return withTransaction((client) => fn(createPostgresTaskTransaction(client)));
  }
  return withMemoryStoreLock(() => fn(createMemoryTaskTransaction()));
}
