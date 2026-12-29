import crypto from "node:crypto";
import { getChild, getParent } from "../blockchain/aureon.js";
import type { ChildOrder, ParentOrder } from "../blockchain/types.js";
import { getConfig } from "../config/env.js";
import {
  listEnhancedDisputes,
  listFounderReviews,
  listRevisionRecords,
  listVerificationDecisions,
  listVerificationReports,
} from "../db/workflowStore.js";
import {
  getOpenTaskRecord,
  listOpenTaskRecords,
  listTaskApplicationRecords,
  withTaskStoreTransaction,
} from "../db/taskStore.js";
import {
  enrichEvidenceWithTaskContext,
  listEvidenceForChild,
} from "./evidence.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../utils/errors.js";
import {
  formatStroopsToUsdc,
  MAX_STROOPS,
  parseAmountToStroops,
} from "../utils/money.js";
import type { VerificationCategory } from "./agreementTypes.js";
import type {
  OpenTask,
  OpenTaskDetail,
  OpenTaskStatus,
  OpenTaskSummary,
  ProviderTaskApplication,
  TaskApplication,
  TaskDeliverablesResponse,
} from "./taskTypes.js";

export interface CreateOpenTaskInput {
  parentOnchainId: number;
  title: string;
  description: string;
  deliverables: string[];
  acceptanceCriteria: OpenTask["acceptanceCriteria"];
  budgetUsdc?: string | undefined;
  budgetStroops?: string | undefined;
  submissionDeadline: string;
  reviewPeriodHours?: number | undefined;
  revisionAllowance?: number | undefined;
  revisionWindowHours?: number | undefined;
  verificationCategory?: VerificationCategory | undefined;
}

export type ParentLoader = (parentId: number) => Promise<ParentOrder>;
export type ChildLoader = (childId: number) => Promise<ChildOrder>;

const STROOPS_AMOUNT_PATTERN = /^[1-9]\d{0,38}$/;
const USDC_AMOUNT_PATTERN = /^\d{1,39}(?:\.\d{1,7})?$/;

function isExpired(task: OpenTask, now = Date.now()): boolean {
  return new Date(task.submissionDeadline).getTime() <= now;
}

function assertTaskOwner(task: OpenTask, actorAddress: string): void {
  if (task.founderAddress !== actorAddress) {
    throw new ForbiddenError(
      "Only the founder who published this task may manage it.",
    );
  }
}

function parseTaskBudget(input: CreateOpenTaskInput): bigint {
  if (input.budgetStroops && input.budgetUsdc) {
    throw new ValidationError("Provide either budgetUsdc or budgetStroops, not both.");
  }

  let budgetStroops: bigint;
  if (input.budgetStroops) {
    if (!STROOPS_AMOUNT_PATTERN.test(input.budgetStroops)) {
      throw new ValidationError(
        "Budget in stroops must be a positive integer with at most 39 digits.",
      );
    }
    budgetStroops = BigInt(input.budgetStroops);
  } else if (input.budgetUsdc) {
    const trimmed = input.budgetUsdc.trim();
    if (!USDC_AMOUNT_PATTERN.test(trimmed)) {
      throw new ValidationError(
        "Budget must be a positive USDC amount with at most 7 decimal places.",
      );
    }
    try {
      budgetStroops = parseAmountToStroops(trimmed);
    } catch (error) {
      throw new ValidationError(
        error instanceof Error ? error.message : "Invalid task budget.",
      );
    }
  } else {
    throw new ValidationError("Provide either budgetUsdc or budgetStroops.");
  }

  if (budgetStroops <= 0n || budgetStroops > MAX_STROOPS) {
    throw new ValidationError(
      "Task budget must be greater than zero and within the supported token range.",
    );
  }
  return budgetStroops;
}

function summarize(
  task: OpenTask,
  applications: TaskApplication[],
  viewer?: string | null,
  includePrivateFields = false,
): OpenTaskSummary {
  const { parentOnchainId: _parentOnchainId, approverAddress: _approverAddress, ...publicFields } =
    task;
  void _parentOnchainId;
  void _approverAddress;
  return {
    ...(includePrivateFields ? task : publicFields),
    applicationCount: applications.length,
    viewerApplication: viewer
      ? applications.find((app) => app.providerAddress === viewer) ?? null
      : null,
  } as OpenTaskSummary;
}

function validateTaskFields(input: CreateOpenTaskInput, budgetStroops: bigint): void {
  if (input.title.trim().length < 3) {
    throw new ValidationError("Task title must be at least 3 characters.");
  }
  if (input.description.trim().length < 10) {
    throw new ValidationError("Task description must be at least 10 characters.");
  }
  if (input.deliverables.length === 0) {
    throw new ValidationError("Provide at least one deliverable.");
  }
  if (input.acceptanceCriteria.length === 0) {
    throw new ValidationError("Provide at least one acceptance criterion.");
  }
  if (budgetStroops <= 0n) {
    throw new ValidationError("Task budget must be greater than zero.");
  }
  const deadline = new Date(input.submissionDeadline);
  if (Number.isNaN(deadline.getTime())) {
    throw new ValidationError("Invalid submission deadline timestamp.");
  }
  if (deadline.getTime() <= Date.now()) {
    throw new ValidationError("Submission deadline must be in the future.");
  }
}

export async function createOpenTask(
  input: CreateOpenTaskInput,
  actorAddress: string,
  parentLoader: ParentLoader = getParent,
): Promise<OpenTaskDetail> {
  const budgetStroops = parseTaskBudget(input);
  validateTaskFields(input, budgetStroops);

  const parent = await parentLoader(input.parentOnchainId);
  if (parent.owner !== actorAddress) {
    throw new ForbiddenError(
      "Only the owner of the parent order may publish a task for it.",
    );
  }
  if (parent.status !== "Active") {
    throw new ConflictError("Only active parent orders can publish open tasks.");
  }

  const unallocated = BigInt(parent.unallocated_budget);
  const remainingEscrow = BigInt(parent.remaining_escrow);
  const available = unallocated < remainingEscrow ? unallocated : remainingEscrow;
  if (available <= 0n) {
    throw new ConflictError(
      "Parent order has no funded, unallocated escrow available for a new task.",
    );
  }

  const config = getConfig();
  const now = new Date().toISOString();
  const task: OpenTask = {
    id: crypto.randomUUID(),
    parentOnchainId: input.parentOnchainId,
    founderAddress: actorAddress,
    approverAddress: parent.approver,
    title: input.title.trim(),
    description: input.description.trim(),
    deliverables: input.deliverables.map((item) => item.trim()).filter(Boolean),
    acceptanceCriteria: input.acceptanceCriteria,
    budgetStroops: budgetStroops.toString(),
    budgetUsdc: formatStroopsToUsdc(budgetStroops),
    assetCode: parent.asset_code,
    paymentAsset: parent.asset_token_address,
    submissionDeadline: new Date(input.submissionDeadline).toISOString(),
    reviewPeriodHours: input.reviewPeriodHours ?? config.DEFAULT_REVIEW_PERIOD_HOURS,
    revisionAllowance: input.revisionAllowance ?? 2,
    revisionWindowHours: input.revisionWindowHours ?? config.DEFAULT_REVISION_WINDOW_HOURS,
    verificationCategory: input.verificationCategory ?? "general",
    status: "open",
    assignedProviderAddress: null,
    assignedChildOnchainId: null,
    createdAt: now,
    updatedAt: now,
  };

  await withTaskStoreTransaction(async (tx) => {
    await tx.lockParentReservation(input.parentOnchainId);
    const alreadyReserved = await tx.getReservedBudgetForParent(
      input.parentOnchainId,
      now,
    );
    if (alreadyReserved + budgetStroops > available) {
      throw new ConflictError(
        `Task budget exceeds the parent's unallocated escrow after reserving active task listings awaiting on-chain allocation (${formatStroopsToUsdc(available)} ${parent.asset_code} available).`,
      );
    }

    await tx.saveTask(task);
    await tx.appendAuditEvent({
      id: crypto.randomUUID(),
      entityType: "open_task",
      entityId: task.id,
      eventType: "open_task_published",
      actorAddress,
      payload: {
        parentOnchainId: task.parentOnchainId,
        budgetStroops: task.budgetStroops,
        submissionDeadline: task.submissionDeadline,
      },
      createdAt: now,
    });
  });

  return {
    ...summarize(task, [], actorAddress, true),
    isOwner: true,
    canApply: false,
    applications: [],
  };
}

export interface TaskListOptions {
  viewerAddress?: string | null;
  search?: string | undefined;
  verificationCategory?: VerificationCategory | undefined;
  sort?: "recent" | "deadline" | "budget_high" | "budget_low" | undefined;
}

export async function listAvailableOpenTasks(
  options: TaskListOptions = {},
): Promise<OpenTaskSummary[]> {
  const [allTasks, allApplications] = await Promise.all([
    listOpenTaskRecords({ status: "open" }),
    listTaskApplicationRecords(),
  ]);
  const viewer = options.viewerAddress ?? null;
  const now = Date.now();
  const term = options.search?.trim().toLowerCase() ?? "";

  const applicationsByTask = new Map<string, TaskApplication[]>();
  for (const app of allApplications) {
    const list = applicationsByTask.get(app.taskId) ?? [];
    list.push(app);
    applicationsByTask.set(app.taskId, list);
  }

  let tasks = allTasks.filter(
    (task) =>
      task.status === "open" &&
      !isExpired(task, now) &&
      (!viewer || task.founderAddress !== viewer) &&
      (!options.verificationCategory ||
        task.verificationCategory === options.verificationCategory),
  );

  if (term) {
    tasks = tasks.filter((task) => {
      const haystack = [
        task.title,
        task.description,
        task.founderAddress,
        task.verificationCategory,
        ...task.deliverables,
        ...task.acceptanceCriteria.map((c) => `${c.title} ${c.description}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }

  const sort = options.sort ?? "recent";
  tasks = [...tasks].sort((a, b) => {
    if (sort === "deadline") {
      return new Date(a.submissionDeadline).getTime() - new Date(b.submissionDeadline).getTime();
    }
    if (sort === "budget_high") {
      const diff = BigInt(b.budgetStroops) - BigInt(a.budgetStroops);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    }
    if (sort === "budget_low") {
      const diff = BigInt(a.budgetStroops) - BigInt(b.budgetStroops);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return tasks.map((task) =>
    summarize(task, applicationsByTask.get(task.id) ?? [], viewer),
  );
}

export async function getOpenTaskDetail(
  taskId: string,
  viewerAddress?: string | null,
): Promise<OpenTaskDetail> {
  const task = await getOpenTaskRecord(taskId);
  if (!task) {
    throw new NotFoundError("Task not found.");
  }
  const applications = await listTaskApplicationRecords({ taskId });
  const viewer = viewerAddress ?? null;
  const isOwner = Boolean(viewer && viewer === task.founderAddress);
  const summary = summarize(task, applications, viewer, isOwner);
  return {
    ...summary,
    isOwner,
    canApply:
      Boolean(viewer) &&
      !isOwner &&
      task.status === "open" &&
      !isExpired(task) &&
      summary.viewerApplication === null,
    ...(isOwner ? { applications } : {}),
  };
}

export async function listFounderOpenTasks(
  founderAddress: string,
): Promise<OpenTaskDetail[]> {
  const [tasks, applications] = await Promise.all([
    listOpenTaskRecords({ founderAddress }),
    listTaskApplicationRecords(),
  ]);
  const byTask = new Map<string, TaskApplication[]>();
  for (const app of applications) {
    const list = byTask.get(app.taskId) ?? [];
    list.push(app);
    byTask.set(app.taskId, list);
  }
  return tasks
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((task) => ({
      ...summarize(task, byTask.get(task.id) ?? [], founderAddress, true),
      isOwner: true,
      canApply: false,
      applications: byTask.get(task.id) ?? [],
    }));
}

export async function applyToOpenTask(params: {
  taskId: string;
  providerAddress: string;
  message: string;
}): Promise<TaskApplication> {
  const now = new Date().toISOString();
  const application: TaskApplication = {
    id: crypto.randomUUID(),
    taskId: params.taskId,
    providerAddress: params.providerAddress,
    message: params.message.trim(),
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  await withTaskStoreTransaction(async (tx) => {
    const task = await tx.getTaskForUpdate(params.taskId);
    if (!task) {
      throw new NotFoundError("Task not found.");
    }
    if (task.founderAddress === params.providerAddress) {
      throw new ForbiddenError("You cannot apply to your own task.");
    }
    if (task.status !== "open") {
      throw new ConflictError("This task is no longer open for applications.");
    }
    if (isExpired(task)) {
      throw new ConflictError(
        "This task deadline has passed and it is no longer accepting applications.",
      );
    }
    if (params.message.trim().length < 5) {
      throw new ValidationError("Application message must be at least 5 characters.");
    }

    const existing = await tx.findApplicationByTaskAndProvider(
      params.taskId,
      params.providerAddress,
    );
    if (existing) {
      throw new ConflictError("You have already applied to this task.");
    }

    await tx.saveApplication(application);
    await tx.appendAuditEvent({
      id: crypto.randomUUID(),
      entityType: "open_task",
      entityId: task.id,
      eventType: "task_application_submitted",
      actorAddress: params.providerAddress,
      payload: { applicationId: application.id },
      createdAt: now,
    });
  });

  return application;
}

export async function acceptTaskApplication(params: {
  taskId: string;
  applicationId: string;
  actorAddress: string;
}): Promise<OpenTaskDetail> {
  await withTaskStoreTransaction(async (tx) => {
    const task = await tx.getTaskForUpdate(params.taskId);
    if (!task) {
      throw new NotFoundError("Task not found.");
    }
    assertTaskOwner(task, params.actorAddress);
    if (task.status !== "open") {
      throw new ConflictError("Only open tasks can accept a provider.");
    }
    if (isExpired(task)) {
      throw new ConflictError(
        "This task deadline has passed and it can no longer accept a provider.",
      );
    }

    const applications = await tx.listApplicationsForUpdate(task.id);
    const target = applications.find((app) => app.id === params.applicationId);
    if (!target || target.taskId !== task.id) {
      throw new NotFoundError("Application not found for this task.");
    }
    if (target.status !== "pending") {
      throw new ConflictError("Only pending applications can be accepted.");
    }
    if (
      applications.some(
        (app) => app.id !== target.id && app.status === "accepted",
      )
    ) {
      throw new ConflictError("This task already has an accepted provider.");
    }

    const now = new Date().toISOString();
    for (const app of applications) {
      if (app.id === target.id) {
        await tx.saveApplication({
          ...app,
          status: "accepted",
          updatedAt: now,
        });
      } else if (app.status === "pending") {
        await tx.saveApplication({
          ...app,
          status: "rejected",
          updatedAt: now,
        });
      }
    }

    await tx.saveTask({
      ...task,
      status: "assigned",
      assignedProviderAddress: target.providerAddress,
      updatedAt: now,
    });
    await tx.appendAuditEvent({
      id: crypto.randomUUID(),
      entityType: "open_task",
      entityId: task.id,
      eventType: "task_provider_accepted",
      actorAddress: params.actorAddress,
      payload: {
        applicationId: target.id,
        providerAddress: target.providerAddress,
      },
      createdAt: now,
    });
  });

  return getOpenTaskDetail(params.taskId, params.actorAddress);
}

export async function rejectTaskApplication(params: {
  taskId: string;
  applicationId: string;
  actorAddress: string;
}): Promise<OpenTaskDetail> {
  await withTaskStoreTransaction(async (tx) => {
    const task = await tx.getTaskForUpdate(params.taskId);
    if (!task) {
      throw new NotFoundError("Task not found.");
    }
    assertTaskOwner(task, params.actorAddress);
    if (task.status !== "open") {
      throw new ConflictError("Only pending applications on open tasks can be rejected.");
    }

    const applications = await tx.listApplicationsForUpdate(task.id);
    const target = applications.find((app) => app.id === params.applicationId);
    if (!target || target.taskId !== task.id) {
      throw new NotFoundError("Application not found for this task.");
    }
    if (target.status !== "pending") {
      throw new ConflictError("Only pending applications can be rejected.");
    }

    const now = new Date().toISOString();
    await tx.saveApplication({
      ...target,
      status: "rejected",
      updatedAt: now,
    });
    await tx.appendAuditEvent({
      id: crypto.randomUUID(),
      entityType: "open_task",
      entityId: task.id,
      eventType: "task_application_rejected",
      actorAddress: params.actorAddress,
      payload: { applicationId: target.id },
      createdAt: now,
    });
  });

  return getOpenTaskDetail(params.taskId, params.actorAddress);
}

export async function cancelOpenTask(params: {
  taskId: string;
  actorAddress: string;
}): Promise<OpenTaskDetail> {
  await withTaskStoreTransaction(async (tx) => {
    const task = await tx.getTaskForUpdate(params.taskId);
    if (!task) {
      throw new NotFoundError("Task not found.");
    }
    assertTaskOwner(task, params.actorAddress);

    const canCancel =
      task.status === "open" ||
      (task.status === "assigned" && task.assignedChildOnchainId === null);
    if (!canCancel) {
      throw new ConflictError(
        task.status === "assigned"
          ? "This task already has a linked on-chain Child Order. Cancel the Child Order on-chain, then refresh the task status."
          : "Only open tasks or accepted tasks without an on-chain Child Order can be cancelled.",
      );
    }

    const now = new Date().toISOString();
    const applications = await tx.listApplicationsForUpdate(task.id);
    await tx.saveTask({
      ...task,
      status: "cancelled",
      updatedAt: now,
    });
    for (const app of applications) {
      if (app.status === "pending" || app.status === "accepted") {
        await tx.saveApplication({
          ...app,
          status: "cancelled",
          updatedAt: now,
        });
      }
    }
    await tx.appendAuditEvent({
      id: crypto.randomUUID(),
      entityType: "open_task",
      entityId: task.id,
      eventType: "open_task_cancelled",
      actorAddress: params.actorAddress,
      payload: {
        previousStatus: task.status,
        releasedReservation: true,
      },
      createdAt: now,
    });
  });

  return getOpenTaskDetail(params.taskId, params.actorAddress);
}

export async function linkTaskChildOrder(
  params: {
    taskId: string;
    childOnchainId: number;
    actorAddress: string;
  },
  childLoader: ChildLoader = getChild,
): Promise<OpenTaskDetail> {
  const task = await getOpenTaskRecord(params.taskId);
  if (!task) {
    throw new NotFoundError("Task not found.");
  }
  if (task.founderAddress !== params.actorAddress) {
    throw new ForbiddenError(
      "Only the founder who published this task may manage it.",
    );
  }
  if (!task.assignedProviderAddress) {
    throw new ConflictError(
      "Accept a provider before linking an on-chain Child Order.",
    );
  }
  if (
    task.assignedChildOnchainId !== null &&
    task.assignedChildOnchainId !== params.childOnchainId
  ) {
    throw new ConflictError(
      `This task is already linked to Child Order #${task.assignedChildOnchainId}.`,
    );
  }

  const child = await childLoader(params.childOnchainId);
  if (child.parent_id !== task.parentOnchainId) {
    throw new ConflictError("Child Order does not belong to this task's Parent Order.");
  }
  if (child.provider !== task.assignedProviderAddress) {
    throw new ConflictError(
      "Child Order provider does not match the provider accepted for this task.",
    );
  }
  let childBudget: bigint;
  try {
    childBudget = BigInt(child.budget);
  } catch {
    throw new ConflictError("Unable to read the on-chain Child Order budget.");
  }
  if (childBudget !== BigInt(task.budgetStroops)) {
    throw new ConflictError(
      "Child Order budget does not match the accepted task budget.",
    );
  }

  const nextStatus: OpenTaskStatus =
    child.status === "Settled"
      ? "completed"
      : child.status === "Cancelled"
        ? "cancelled"
        : "assigned";

  await withTaskStoreTransaction(async (tx) => {
    const locked = await tx.getTaskForUpdate(task.id);
    if (!locked) {
      throw new NotFoundError("Task not found.");
    }
    assertTaskOwner(locked, params.actorAddress);
    if (!locked.assignedProviderAddress) {
      throw new ConflictError(
        "Accept a provider before linking an on-chain Child Order.",
      );
    }
    if (locked.status === "cancelled" && locked.assignedChildOnchainId === null) {
      throw new ConflictError(
        "Cancelled tasks cannot be linked to an on-chain Child Order.",
      );
    }
    if (
      locked.assignedChildOnchainId !== null &&
      locked.assignedChildOnchainId !== params.childOnchainId
    ) {
      throw new ConflictError(
        `This task is already linked to Child Order #${locked.assignedChildOnchainId}.`,
      );
    }
    const duplicate = await tx.findTaskByChildOnchainId(
      params.childOnchainId,
      locked.id,
    );
    if (duplicate) {
      throw new ConflictError(
        "This on-chain Child Order is already linked to another task.",
      );
    }

    const childChanged =
      locked.assignedChildOnchainId !== params.childOnchainId;
    const statusChanged = locked.status !== nextStatus;
    if (!childChanged && !statusChanged) return;

    const now = new Date().toISOString();
    await tx.saveTask({
      ...locked,
      status: nextStatus,
      assignedChildOnchainId: params.childOnchainId,
      updatedAt: now,
    });
    if (nextStatus === "cancelled") {
      const applications = await tx.listApplicationsForUpdate(locked.id);
      for (const app of applications) {
        if (app.status === "accepted" || app.status === "pending") {
          await tx.saveApplication({
            ...app,
            status: "cancelled",
            updatedAt: now,
          });
        }
      }
    }
    await tx.appendAuditEvent({
      id: crypto.randomUUID(),
      entityType: "open_task",
      entityId: locked.id,
      eventType: childChanged
        ? "open_task_child_linked"
        : "open_task_child_status_synced",
      actorAddress: params.actorAddress,
      payload: {
        childOnchainId: params.childOnchainId,
        childStatus: child.status,
        previousStatus: locked.status,
        status: nextStatus,
      },
      createdAt: now,
    });
  });

  return getOpenTaskDetail(params.taskId, params.actorAddress);
}

export async function resolveTaskDeliverableTarget(
  params: {
    taskId: string;
    actorAddress: string;
    childId?: number | undefined;
  },
  childLoader: ChildLoader = getChild,
): Promise<{ task: OpenTask; child: ChildOrder }> {
  const task = await getOpenTaskRecord(params.taskId);
  if (!task) {
    throw new NotFoundError("Task not found.");
  }
  if (!task.assignedProviderAddress) {
    throw new ConflictError(
      "This task does not have an accepted provider yet.",
    );
  }
  if (task.assignedProviderAddress !== params.actorAddress) {
    throw new ForbiddenError(
      "Only the provider assigned to this task may submit deliverables.",
    );
  }
  if (task.status !== "assigned") {
    throw new ConflictError(
      task.status === "cancelled"
        ? "Deliverables cannot be submitted for a cancelled task."
        : task.status === "completed"
          ? "This task is already completed."
          : "Deliverables can only be submitted for an accepted, in-progress task.",
    );
  }
  if (!task.assignedChildOnchainId) {
    throw new ConflictError(
      "The founder must create and link the on-chain Child Order before deliverables can be submitted.",
    );
  }
  if (
    params.childId !== undefined &&
    params.childId !== task.assignedChildOnchainId
  ) {
    throw new ConflictError(
      "Child Order does not match the Child Order linked to this task.",
    );
  }

  const child = await childLoader(task.assignedChildOnchainId);
  if (child.parent_id !== task.parentOnchainId) {
    throw new ConflictError(
      "Linked Child Order does not belong to this task's Parent Order.",
    );
  }
  if (
    child.provider !== task.assignedProviderAddress ||
    child.provider !== params.actorAddress
  ) {
    throw new ForbiddenError(
      "Only the provider assigned to this task's on-chain Child Order may submit deliverables.",
    );
  }
  if (child.status === "Settled" || child.status === "Cancelled") {
    throw new ConflictError(
      `Child Order #${child.id} is ${child.status.toLowerCase()} and no longer accepts deliverables.`,
    );
  }

  return { task, child };
}

export async function listTaskDeliverables(
  taskId: string,
  actorAddress: string,
): Promise<TaskDeliverablesResponse> {
  const task = await getOpenTaskRecord(taskId);
  if (!task) {
    throw new NotFoundError("Task not found.");
  }
  if (
    actorAddress !== task.founderAddress &&
    actorAddress !== task.assignedProviderAddress
  ) {
    throw new ForbiddenError(
      "Only the task founder or assigned provider may view deliverables.",
    );
  }

  const childId = task.assignedChildOnchainId;
  if (childId === null) {
    return {
      taskId: task.id,
      taskTitle: task.title,
      childOnchainId: null,
      submissions: [],
      latestDecision: null,
      founderReviews: [],
      aiReports: [],
      revisions: [],
      disputes: [],
    };
  }

  const [rawSubmissions, decisions, reviews, reports, revisions, disputes] =
    await Promise.all([
      listEvidenceForChild(childId),
      listVerificationDecisions(childId),
      listFounderReviews(childId),
      listVerificationReports(childId),
      listRevisionRecords(childId),
      listEnhancedDisputes(childId),
    ]);
  const submissions = await enrichEvidenceWithTaskContext(rawSubmissions);

  return {
    taskId: task.id,
    taskTitle: task.title,
    childOnchainId: childId,
    submissions,
    latestDecision: decisions[0] ?? null,
    founderReviews: reviews,
    aiReports: reports,
    revisions,
    disputes,
  };
}

export async function listProviderTaskApplications(
  providerAddress: string,
): Promise<ProviderTaskApplication[]> {
  const applications = await listTaskApplicationRecords({ providerAddress });
  const taskIds = Array.from(new Set(applications.map((app) => app.taskId)));
  if (taskIds.length === 0) return [];
  const [tasks, allApplications] = await Promise.all([
    Promise.all(taskIds.map((id) => getOpenTaskRecord(id))),
    listTaskApplicationRecords(),
  ]);
  const taskById = new Map(
    tasks.filter((task): task is OpenTask => task !== null).map((task) => [task.id, task]),
  );
  return applications
    .filter((app) => taskById.has(app.taskId))
    .map((app) => {
      const task = taskById.get(app.taskId)!;
      const taskApps = allApplications.filter((item) => item.taskId === task.id);
      return {
        ...app,
        task: summarize(task, taskApps, providerAddress),
      };
    })
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}
