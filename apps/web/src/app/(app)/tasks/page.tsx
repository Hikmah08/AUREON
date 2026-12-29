"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Compass,
  FileSignature,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Upload,
  XCircle,
} from "lucide-react";
import {
  api,
  assetCodeForToken,
  formatAssetAmount,
  formatAssetFromStroops,
  getApiAuthToken,
  isAssetCode,
  isPositiveAssetAmount,
  resolveOrderAsset,
  shortAddress,
} from "@/lib/api";
import type {
  AssetCode,
  OpenTaskDetail,
  OpenTaskSummary,
  ParentOrder,
  ProviderTaskApplication,
  TaskApplication,
  TaskDeliverablesResponse,
  VerificationCategory,
} from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  AddressChip,
  Button,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

const CATEGORY_LABELS: Record<VerificationCategory, string> = {
  software_development: "Software development",
  research_analysis: "Research & analysis",
  content_writing: "Content writing",
  design: "Design",
  general: "General",
};

const CATEGORIES = Object.keys(CATEGORY_LABELS) as VerificationCategory[];

const SORT_OPTIONS = [
  { value: "recent", label: "Newest first" },
  { value: "deadline", label: "Closing soonest" },
  { value: "budget_high", label: "Highest budget" },
  { value: "budget_low", label: "Lowest budget" },
] as const;

type SortValue = (typeof SORT_OPTIONS)[number]["value"];
type Tab = "explore" | "applications" | "mine";

interface CriterionDraft {
  criterionKey: string;
  title: string;
  description: string;
  required: boolean;
}

const CRITERION_KEY_RE = /^[a-zA-Z0-9_-]{2,60}$/;

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function daysUntil(value: string): number {
  return Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000);
}

function isoDateInDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function compareStroops(left: string, right: string): number {
  const a = BigInt(left);
  const b = BigInt(right);
  return a > b ? 1 : a < b ? -1 : 0;
}

function isPositiveStroops(value: string): boolean {
  try {
    return BigInt(value) > BigInt(0);
  } catch {
    return false;
  }
}

function isDeadlinePassed(value: string): boolean {
  return new Date(value).getTime() <= Date.now();
}

function taskAssetCode(
  task: Pick<OpenTaskSummary, "assetCode" | "paymentAsset">,
): AssetCode {
  return isAssetCode(task.assetCode)
    ? task.assetCode
    : assetCodeForToken(task.paymentAsset);
}

function taskLifecycleBadge(
  task: Pick<OpenTaskSummary, "status" | "assignedChildOnchainId">,
): string {
  if (task.status === "assigned") {
    return task.assignedChildOnchainId ? "CHILD_ORDER_LINKED" : "AWAITING_CHILD_ORDER";
  }
  return task.status.toUpperCase();
}

function TaskMeta({ task }: { task: OpenTaskSummary }) {
  const remaining = daysUntil(task.submissionDeadline);
  const assetCode = taskAssetCode(task);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-3">
      <span className="inline-flex items-center gap-1.5 text-ink">
        <CircleDollarSign className="h-3.5 w-3.5" />
        <span className="font-medium tabular-nums">
          {formatAssetAmount(task.budgetUsdc, assetCode)}
        </span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <CalendarClock className="h-3.5 w-3.5" />
        {formatDate(task.submissionDeadline)}
        {remaining >= 0 ? ` (${remaining === 0 ? "today" : `${remaining}d left`})` : " (expired)"}
      </span>
      <span className="rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info">
        {CATEGORY_LABELS[task.verificationCategory]}
      </span>
      {task.applicationCount > 0 && (
        <span>
          {task.applicationCount} application{task.applicationCount === 1 ? "" : "s"}
        </span>
      )}
    </div>
  );
}

function ApplicationRow({
  application,
  taskStatus,
  busy,
  onDecision,
}: {
  application: TaskApplication;
  taskStatus: OpenTaskSummary["status"];
  busy: string | null;
  onDecision: (decision: "accept" | "reject") => void;
}) {
  return (
    <li className="inset p-3.5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <AddressChip address={application.providerAddress} />
            <StatusBadge
              status={
                application.status === "pending"
                  ? "PENDING"
                  : application.status === "accepted"
                    ? "ACCEPTED"
                    : application.status === "rejected"
                      ? "REJECTED"
                      : "CANCELLED"
              }
            />
          </div>
          <p className="mt-1.5 leading-relaxed text-ink-2">{application.message}</p>
          <p className="mt-1 text-ink-3">Applied {formatDateTime(application.createdAt)}</p>
        </div>
        {taskStatus === "open" && application.status === "pending" && (
          <div className="flex shrink-0 gap-2">
            <Button
              variant="success"
              size="sm"
              loading={busy === `accept-${application.id}`}
              onClick={() => onDecision("accept")}
              aria-label={`Accept ${application.providerAddress}`}
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            >
              Accept
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busy === `reject-${application.id}`}
              onClick={() => onDecision("reject")}
              aria-label={`Reject ${application.providerAddress}`}
              icon={<XCircle className="h-3.5 w-3.5" />}
            >
              Reject
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

export default function ExploreTasksPage() {
  const { address, authToken, connect, ensureAuth } = useWallet();

  const [tab, setTab] = useState<Tab>("explore");
  const [tasks, setTasks] = useState<OpenTaskSummary[]>([]);
  const [myTasks, setMyTasks] = useState<OpenTaskDetail[]>([]);
  const [myApplications, setMyApplications] = useState<ProviderTaskApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | VerificationCategory>("ALL");
  const [sort, setSort] = useState<SortValue>("recent");

  const [selectedTask, setSelectedTask] = useState<OpenTaskDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [taskDeliverables, setTaskDeliverables] =
    useState<TaskDeliverablesResponse | null>(null);
  const [deliverablesLoading, setDeliverablesLoading] = useState(false);
  const [deliverablesError, setDeliverablesError] = useState<string | null>(null);
  const [deliverableNotice, setDeliverableNotice] = useState<string | null>(null);
  const [deliverableDescription, setDeliverableDescription] = useState("");
  const [deliverableLinks, setDeliverableLinks] = useState("");
  const [deliverableFile, setDeliverableFile] = useState<File | null>(null);
  const [submittingDeliverable, setSubmittingDeliverable] = useState(false);
  const [applicationMessage, setApplicationMessage] = useState("");
  const [applyError, setApplyError] = useState<string | null>(null);
  const [childOrderInputs, setChildOrderInputs] = useState<Record<string, string>>({});

  const [parents, setParents] = useState<ParentOrder[]>([]);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [parentId, setParentId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deliverablesText, setDeliverablesText] = useState("");
  const [criteria, setCriteria] = useState<CriterionDraft[]>([
    { criterionKey: "primary_requirement", title: "Primary requirement", description: "", required: true },
  ]);
  const [budget, setBudget] = useState("");
  const [deadlineDays, setDeadlineDays] = useState("7");
  const [category, setCategory] = useState<VerificationCategory>("general");
  const [reviewHours, setReviewHours] = useState("120");
  const [revisionAllowance, setRevisionAllowance] = useState("2");

  const fetchPageData = useCallback(async () => {
    const hasSession = Boolean(getApiAuthToken());
    const [openTasks, ownTasks, applications, parentList] = await Promise.all([
      api.listOpenTasks(),
      hasSession ? api.listMyOpenTasks() : Promise.resolve([]),
      hasSession ? api.listMyTaskApplications() : Promise.resolve([]),
      hasSession ? api.listParents() : Promise.resolve([]),
    ]);
    return { openTasks, ownTasks, applications, parentList };
  }, []);

  const loadExplore = useCallback(async () => {
    try {
      const { openTasks, ownTasks, applications, parentList } = await fetchPageData();
      setTasks(openTasks);
      setMyTasks(ownTasks);
      setMyApplications(applications);
      setParents(parentList);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load open tasks.");
    } finally {
      setLoading(false);
    }
  }, [fetchPageData]);

  const identityKey = `${address ?? ""}:${authToken ?? ""}`;
  const [renderedAddress, setRenderedAddress] = useState<string | null>(address);
  const [renderedIdentity, setRenderedIdentity] = useState(identityKey);

  if (renderedAddress !== address) {
    setRenderedAddress(address);
    setTab("explore");
    setTasks([]);
    setMyTasks([]);
    setMyApplications([]);
    setParents([]);
    setSearch("");
    setCategoryFilter("ALL");
    setSort("recent");
    setNotice(null);
    setActionError(null);
    setPublishOpen(false);
    setPublishError(null);
    setPublishing(false);
    setParentId("");
  }

  if (renderedIdentity !== identityKey) {
    setRenderedIdentity(identityKey);
    setSelectedTask(null);
    setDetailError(null);
    setDetailLoading(false);
    setApplyError(null);
    setApplicationMessage("");
    setChildOrderInputs({});
    setLoading(true);
  }

  useEffect(() => {
    let active = true;
    fetchPageData()
      .then(({ openTasks, ownTasks, applications, parentList }) => {
        if (!active) return;
        setTasks(openTasks);
        setMyTasks(ownTasks);
        setMyApplications(applications);
        setParents(parentList);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load open tasks.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchPageData, address, authToken]);

  const availableTasks = useMemo(() => {
    const term = search.trim().toLowerCase();
    return tasks
      .filter((task) => task.status === "open")
      .filter((task) => !address || task.founderAddress !== address)
      .filter((task) => categoryFilter === "ALL" || task.verificationCategory === categoryFilter)
      .filter((task) => {
        if (!term) return true;
        return [
          task.title,
          task.description,
          task.founderAddress,
          ...task.deliverables,
          ...task.acceptanceCriteria.map((c) => `${c.title} ${c.description}`),
        ]
          .join(" ")
          .toLowerCase()
          .includes(term);
      })
      .sort((a, b) => {
        if (sort === "deadline") {
          return new Date(a.submissionDeadline).getTime() - new Date(b.submissionDeadline).getTime();
        }
        if (sort === "budget_high") {
          return compareStroops(b.budgetStroops, a.budgetStroops);
        }
        if (sort === "budget_low") {
          return compareStroops(a.budgetStroops, b.budgetStroops);
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [tasks, address, categoryFilter, search, sort]);

  const eligibleParents = useMemo(
    () =>
      parents.filter(
        (parent) =>
          Boolean(address) &&
          parent.owner === address &&
          parent.status === "Active" &&
          isPositiveStroops(parent.unallocated_budget) &&
          isPositiveStroops(parent.remaining_escrow),
      ),
    [parents, address],
  );

  async function openDetails(taskId: string) {
    setSelectedTask(null);
    setTaskDeliverables(null);
    setDeliverablesError(null);
    setDeliverableNotice(null);
    setDetailError(null);
    setApplyError(null);
    setApplicationMessage("");
    setDetailLoading(true);
    try {
      const detail = await api.getOpenTask(taskId);
      setSelectedTask(detail);
      if (
        getApiAuthToken() &&
        (detail.isOwner || detail.assignedProviderAddress === address)
      ) {
        await loadTaskDeliverables(taskId);
      }
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : "Failed to load task details.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function loadTaskDeliverables(taskId: string) {
    setDeliverablesLoading(true);
    setDeliverablesError(null);
    try {
      setTaskDeliverables(await api.getTaskDeliverables(taskId));
    } catch (err) {
      setDeliverablesError(
        err instanceof Error ? err.message : "Failed to load deliverable history.",
      );
    } finally {
      setDeliverablesLoading(false);
    }
  }

  async function handleSubmitDeliverable(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTask) return;
    setDeliverablesError(null);
    setDeliverableNotice(null);
    if (!address || selectedTask.assignedProviderAddress !== address) {
      setDeliverablesError("Only the provider assigned to this task may submit deliverables.");
      return;
    }
    if (selectedTask.status !== "assigned" || !selectedTask.assignedChildOnchainId) {
      setDeliverablesError(
        "The founder must accept your application and link its Child Order before submission.",
      );
      return;
    }
    if (
      !deliverableFile &&
      !deliverableDescription.trim() &&
      !deliverableLinks.trim()
    ) {
      setDeliverablesError("Add a file, description, or at least one evidence link.");
      return;
    }

    setSubmittingDeliverable(true);
    try {
      const token = await ensureAuth();
      if (!token) {
        throw new Error("Wallet signature authentication is required to submit deliverables.");
      }
      const formData = new FormData();
      formData.append("childId", String(selectedTask.assignedChildOnchainId));
      if (deliverableDescription.trim()) {
        formData.append("description", deliverableDescription.trim());
      }
      if (deliverableLinks.trim()) {
        formData.append(
          "evidenceLinks",
          JSON.stringify(
            deliverableLinks
              .split(/\r?\n/)
              .map((link) => link.trim())
              .filter(Boolean),
          ),
        );
      }
      if (deliverableFile) formData.append("file", deliverableFile);

      const record = await api.submitTaskDeliverable(selectedTask.id, formData, token);
      setDeliverableFile(null);
      setDeliverableDescription("");
      setDeliverableLinks("");
      setDeliverableNotice(
        `Deliverable v${record.version} saved. Anchor its SHA-256 hash from Evidence before founder verification.`,
      );
      await loadTaskDeliverables(selectedTask.id);
    } catch (err) {
      setDeliverablesError(
        err instanceof Error ? err.message : "Failed to submit deliverable.",
      );
    } finally {
      setSubmittingDeliverable(false);
    }
  }

  async function refreshTaskState(taskId: string | null) {
    await loadExplore();
    if (!taskId || !selectedTask || selectedTask.id !== taskId) return;
    try {
      const detail = await api.getOpenTask(taskId);
      setSelectedTask(detail);
    } catch {
      setSelectedTask(null);
    }
  }

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTask) return;
    setApplyError(null);
    setNotice(null);
    if (applicationMessage.trim().length < 5) {
      setApplyError("Write a short message to the founder describing your relevant experience.");
      return;
    }
    setBusy(`apply-${selectedTask.id}`);
    try {
      let wallet = address;
      if (!wallet) {
        wallet = await connect();
        if (!wallet) return;
      }
      const token = await ensureAuth();
      if (!token) {
        setApplyError("Wallet connection and signature authentication are required.");
        return;
      }
      await api.applyToOpenTask(selectedTask.id, applicationMessage.trim());
      setNotice("Application submitted. You can track its status in My applications.");
      setApplicationMessage("");
      setSelectedTask(null);
      setTab("applications");
      await loadExplore();
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : "Failed to submit application.");
    } finally {
      setBusy(null);
    }
  }

  async function handleApplicationDecision(
    taskId: string,
    applicationId: string,
    decision: "accept" | "reject",
  ) {
    setActionError(null);
    setNotice(null);
    setBusy(`${decision}-${applicationId}`);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Authenticate with your founder wallet first.");
      if (decision === "accept") {
        await api.acceptTaskApplication(taskId, applicationId);
        setNotice(
          "Provider accepted in the marketplace. This does not create an on-chain Child Order or allocate escrow yet. Create the Child Order from the Parent Order page, then link its ID to this task.",
        );
      } else {
        await api.rejectTaskApplication(taskId, applicationId);
        setNotice("Application rejected. The task remains open for other providers.");
      }
      await refreshTaskState(taskId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update application.");
    } finally {
      setBusy(null);
    }
  }

  async function handleCancelTask(taskId: string) {
    setActionError(null);
    setNotice(null);
    setBusy(`cancel-${taskId}`);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Authenticate with your founder wallet first.");
      await api.cancelOpenTask(taskId);
      setNotice(
        "Marketplace task cancelled. Pending applications were closed and any unlinked reservation was released.",
      );
      await refreshTaskState(taskId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to cancel task.");
    } finally {
      setBusy(null);
    }
  }

  async function submitChildOrderLink(taskId: string, childOnchainId: number) {
    setActionError(null);
    setNotice(null);
    setBusy(`child-order-${taskId}`);
    try {
      const token = await ensureAuth();
      if (!token) throw new Error("Authenticate with your founder wallet first.");
      const updated = await api.linkOpenTaskChildOrder(taskId, childOnchainId);
      if (updated.status === "completed") {
        setNotice(`Child Order #${childOnchainId} is settled. Task marked completed.`);
      } else if (updated.status === "cancelled") {
        setNotice(`Child Order #${childOnchainId} is cancelled. Task marked cancelled.`);
      } else {
        setNotice(
          `Child Order #${childOnchainId} linked to this task. On-chain escrow and verification now govern the work.`,
        );
      }
      setChildOrderInputs((current) => ({ ...current, [taskId]: "" }));
      await refreshTaskState(taskId);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to link the on-chain Child Order.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleLinkChildOrder(taskId: string) {
    const raw = (childOrderInputs[taskId] ?? "").trim();
    const childOnchainId = Number(raw);
    if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(childOnchainId)) {
      setActionError("Enter a valid positive on-chain Child Order ID.");
      return;
    }
    await submitChildOrderLink(taskId, childOnchainId);
  }

  async function handleSyncChildOrder(taskId: string, childOnchainId: number) {
    await submitChildOrderLink(taskId, childOnchainId);
  }

  function resetPublishForm() {
    setPublishError(null);
    setParentId(eligibleParents[0] ? String(eligibleParents[0].id) : "");
    setTitle("");
    setDescription("");
    setDeliverablesText("");
    setCriteria([
      { criterionKey: "primary_requirement", title: "Primary requirement", description: "", required: true },
    ]);
    setBudget("");
    setDeadlineDays("7");
    setCategory("general");
    setReviewHours("120");
    setRevisionAllowance("2");
  }

  function openPublish() {
    resetPublishForm();
    setPublishOpen(true);
  }

  function updateCriterion(index: number, patch: Partial<CriterionDraft>) {
    setCriteria((current) =>
      current.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setPublishError(null);
    setNotice(null);

    if (
      !parentId ||
      !Number.isSafeInteger(Number(parentId)) ||
      Number(parentId) <= 0 ||
      !eligibleParents.some((parent) => String(parent.id) === parentId)
    ) {
      setPublishError("Select an active parent order owned by your connected wallet.");
      return;
    }
    if (title.trim().length < 3) {
      setPublishError("Title must be at least 3 characters.");
      return;
    }
    if (description.trim().length < 10) {
      setPublishError("Description must be at least 10 characters.");
      return;
    }
    const deliverables = deliverablesText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (deliverables.length === 0 || deliverables.some((d) => d.length < 2)) {
      setPublishError("Provide at least one deliverable (minimum 2 characters each).");
      return;
    }
    if (!isPositiveAssetAmount(budget)) {
      setPublishError(
        `Budget must be a positive ${selectedParent ? resolveOrderAsset(selectedParent).code : "asset"} amount.`,
      );
      return;
    }
    const days = Number(deadlineDays);
    if (!Number.isFinite(days) || days < 1) {
      setPublishError("Deadline must be at least 1 day from now.");
      return;
    }
    const review = Number(reviewHours);
    if (!Number.isInteger(review) || review < 1 || review > 720) {
      setPublishError("Review period must be a whole number between 1 and 720 hours.");
      return;
    }
    const revisionLimit = Number(revisionAllowance);
    if (!Number.isInteger(revisionLimit) || revisionLimit < 0 || revisionLimit > 20) {
      setPublishError("Revisions allowed must be a whole number between 0 and 20.");
      return;
    }
    for (const [idx, criterion] of criteria.entries()) {
      if (!CRITERION_KEY_RE.test(criterion.criterionKey.trim())) {
        setPublishError(
          `Criterion ${idx + 1}: key must be 2-60 characters using letters, numbers, underscore or hyphen.`,
        );
        return;
      }
      if (criterion.title.trim().length < 3) {
        setPublishError(`Criterion ${idx + 1}: title must be at least 3 characters.`);
        return;
      }
      if (criterion.description.trim().length < 3) {
        setPublishError(`Criterion ${idx + 1}: description must be at least 3 characters.`);
        return;
      }
    }

    setPublishing(true);
    try {
      let wallet = address;
      if (!wallet) {
        wallet = await connect();
        if (!wallet) return;
      }
      const token = await ensureAuth();
      if (!token) {
        setPublishError("Wallet connection and signature authentication are required.");
        return;
      }
      const created = await api.createOpenTask({
        parentOnchainId: Number(parentId),
        title: title.trim(),
        description: description.trim(),
        deliverables,
        acceptanceCriteria: criteria.map((c) => ({
          criterionKey: c.criterionKey.trim(),
          title: c.title.trim(),
          description: c.description.trim(),
          required: c.required,
        })),
        budgetUsdc: budget.trim(),
        submissionDeadline: isoDateInDays(days),
        reviewPeriodHours: review,
        revisionAllowance: revisionLimit,
        verificationCategory: category,
      });
      setPublishOpen(false);
      resetPublishForm();
      setNotice(
        `Task "${created.title}" published in ${taskAssetCode(created)}. Providers can now discover and apply to it.`,
      );
      setTab("mine");
      await loadExplore();
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : "Failed to publish task.");
    } finally {
      setPublishing(false);
    }
  }

  const selectedParent = eligibleParents.find((p) => String(p.id) === parentId);

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Discover work"
        title="Explore Tasks"
        subtitle="Find open tasks published by other founders. Apply with your connected Stellar wallet, or publish a task backed by your funded parent escrow."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadExplore()}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={openPublish}
              className="btn btn-primary btn-sm"
              disabled={!address}
              title={address ? undefined : "Connect your founder wallet to publish a task"}
            >
              <Plus className="h-3.5 w-3.5" />
              Publish Task
            </button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={loadExplore} />}
      {notice && <Notice tone="success">{notice}</Notice>}
      {actionError && (
        <div role="alert" className="rounded-xl bg-bad-soft p-4 text-xs text-bad">
          {actionError}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["explore", `Open tasks (${availableTasks.length})`],
            ["applications", `My applications (${myApplications.length})`],
            ["mine", `My tasks (${myTasks.length})`],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            aria-pressed={tab === value}
            className={`btn btn-sm ${tab === value ? "btn-primary" : "btn-secondary"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "explore" && (
        <>
          <div className="panel p-4">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_200px_180px]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search tasks, criteria or founder address..."
                  aria-label="Search open tasks"
                  className="input mt-0 pl-9"
                />
              </div>
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(e.target.value as "ALL" | VerificationCategory)
                }
                className="input mt-0"
              >
                <option value="ALL">All categories</option>
                {CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {CATEGORY_LABELS[value]}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort tasks"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortValue)}
                className="input mt-0"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
              {address
                ? "Tasks published by your own wallet are hidden automatically."
                : "Connect a wallet to apply or publish a task. Tasks from your own wallet are hidden after you connect."}
            </p>
          </div>

          {loading && tasks.length === 0 ? (
            <LoadingSkeleton rows={3} height={120} />
          ) : availableTasks.length === 0 ? (
            <EmptyState
              title={tasks.length === 0 ? "No open tasks yet" : "No tasks match your filters"}
              description={
                tasks.length === 0
                  ? "Founders who have funded parent escrow can publish open tasks here for providers to discover."
                  : "Try clearing the search or category filter."
              }
              icon={<Compass className="h-6 w-6" />}
              action={
                tasks.length > 0 ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setSearch("");
                      setCategoryFilter("ALL");
                    }}
                  >
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid gap-4">
              {availableTasks.map((task) => (
                <article key={task.id} className="panel p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-ink">{task.title}</h2>
                        <StatusBadge status={task.status} />
                        {task.viewerApplication && (
                          <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok">
                            {task.viewerApplication.status === "pending"
                              ? "Applied"
                              : task.viewerApplication.status}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 line-clamp-2 max-w-3xl text-xs leading-relaxed text-ink-2">
                        {task.description}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-3">
                        <span className="inline-flex items-center gap-1.5">
                          Founder
                          <AddressChip address={task.founderAddress} />
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0">
                      <button
                        type="button"
                        onClick={() => void openDetails(task.id)}
                        className="btn btn-secondary btn-sm"
                      >
                        View details <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 border-t border-line pt-3">
                    <TaskMeta task={task} />
                  </div>
                  <div className="mt-3 grid gap-3 lg:grid-cols-2">
                    <div className="inset p-3">
                      <p className="text-[11px] font-medium tracking-wider text-ink-3">
                        ACCEPTANCE CRITERIA
                      </p>
                      <ul className="mt-1.5 space-y-1 text-xs text-ink-2">
                        {task.acceptanceCriteria.slice(0, 3).map((criterion) => (
                          <li key={criterion.criterionKey} className="flex items-start gap-2">
                            <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-ok" />
                            <span>{criterion.title}</span>
                          </li>
                        ))}
                        {task.acceptanceCriteria.length > 3 && (
                          <li className="text-ink-3">
                            +{task.acceptanceCriteria.length - 3} more criteria
                          </li>
                        )}
                      </ul>
                    </div>
                    <div className="inset p-3">
                      <p className="text-[11px] font-medium tracking-wider text-ink-3">
                        DELIVERABLES
                      </p>
                      <ul className="mt-1.5 space-y-1 text-xs text-ink-2">
                        {task.deliverables.slice(0, 3).map((deliverable, index) => (
                          <li key={`${task.id}-deliverable-${index}`} className="flex items-start gap-2">
                            <FileSignature className="mt-0.5 h-3 w-3 shrink-0 text-info" />
                            <span>{deliverable}</span>
                          </li>
                        ))}
                        {task.deliverables.length > 3 && (
                          <li className="text-ink-3">
                            +{task.deliverables.length - 3} more deliverables
                          </li>
                        )}
                      </ul>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {tab === "applications" && (
        <>
          {!address ? (
            <Notice tone="info" title="Connect your provider wallet">
              Connect a wallet in the header to view the applications linked to your account.
            </Notice>
          ) : myApplications.length === 0 ? (
            <EmptyState
              title="No applications yet"
              description="Browse open tasks and submit an application to start working with a founder."
              icon={<Send className="h-6 w-6" />}
              action={
                <button type="button" className="btn btn-primary" onClick={() => setTab("explore")}>
                  Explore open tasks
                </button>
              }
            />
          ) : (
            <div className="grid gap-4">
              {myApplications.map((application) => (
                <article key={application.id} className="panel p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-ink">
                          {application.task.title}
                        </h2>
                        <StatusBadge
                          status={
                            application.status === "pending"
                              ? "PENDING"
                              : application.status === "accepted"
                                ? "ACCEPTED"
                                : application.status === "rejected"
                                  ? "REJECTED"
                                  : "CANCELLED"
                          }
                        />
                        <StatusBadge status={taskLifecycleBadge(application.task)} />
                      </div>
                      <p className="mt-1.5 text-xs text-ink-2">
                        {formatAssetAmount(
                          application.task.budgetUsdc,
                          taskAssetCode(application.task),
                        )}{" "}
                        - closes {formatDate(application.task.submissionDeadline)}
                      </p>
                      <p className="mt-2 max-w-3xl text-xs leading-relaxed text-ink-3">
                        {application.message}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void openDetails(application.task.id)}
                    >
                      View task <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  {application.status === "accepted" && application.task.assignedChildOnchainId && (
                    <p className="mt-3 text-xs text-ok">
                      Linked on-chain as Child Order #{application.task.assignedChildOnchainId}. Check
                      Provider Desk for agreement and evidence steps.
                    </p>
                  )}
                  {application.status === "accepted" && !application.task.assignedChildOnchainId && (
                    <p className="mt-3 text-xs text-ink-3">
                      Marketplace acceptance recorded. The founder has not created or linked the
                      on-chain Child Order yet; escrow has not been allocated to you.
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {tab === "mine" && (
        <>
          {!address ? (
            <Notice tone="info" title="Connect your founder wallet">
              Connect the wallet that owns your parent orders to see tasks you have published.
            </Notice>
          ) : myTasks.length === 0 ? (
            <EmptyState
              title="You have not published any tasks"
              description="Publish a task against a funded active parent order so providers can discover and apply to it."
              icon={<FileSignature className="h-6 w-6" />}
              action={
                <button type="button" className="btn btn-primary" onClick={openPublish}>
                  <Plus className="h-3.5 w-3.5" /> Publish Task
                </button>
              }
            />
          ) : (
            <div className="grid gap-4">
              {myTasks.map((task) => (
                <article key={task.id} className="panel p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-ink">{task.title}</h2>
                        <StatusBadge status={taskLifecycleBadge(task)} />
                        <span className="text-[11px] text-ink-3">
                          Listing: {task.status}
                        </span>
                      </div>
                      <p className="mt-2 max-w-3xl text-xs leading-relaxed text-ink-2">
                        {task.description}
                      </p>
                      <div className="mt-3">
                        <TaskMeta task={task} />
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void openDetails(task.id)}
                      >
                        Details <ArrowRight className="h-3 w-3" />
                      </button>
                      {(task.status === "open" ||
                        (task.status === "assigned" && !task.assignedChildOnchainId)) && (
                        <Button
                          variant="danger"
                          size="sm"
                          loading={busy === `cancel-${task.id}`}
                          onClick={() => void handleCancelTask(task.id)}
                          icon={<XCircle className="h-3.5 w-3.5" />}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>

                  {task.status === "assigned" && task.assignedProviderAddress && (
                    <div className="mt-4 rounded-xl bg-ok-soft p-3.5 text-xs text-ok">
                      <p className="font-medium">Provider accepted</p>
                      <p className="mt-1">
                        <span className="font-mono">
                          {shortAddress(task.assignedProviderAddress)}
                        </span>{" "}
                        was accepted in the marketplace for{" "}
                        {formatAssetAmount(task.budgetUsdc, taskAssetCode(task))}.
                      </p>
                      {task.assignedChildOnchainId ? (
                        <p className="mt-1">
                          On-chain Child Order #{task.assignedChildOnchainId} is linked. Escrow
                          allocation and the work lifecycle are governed by that Child Order and
                          its agreement.
                        </p>
                      ) : (
                        <p className="mt-1">
                          Marketplace acceptance only: no on-chain Child Order exists yet and escrow
                          has not been allocated. Create the Child Order from the Parent Order page,
                          then link its ID here to connect the task lifecycle.
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {task.parentOnchainId ? (
                          <Link
                            href={`/orders/${task.parentOnchainId}`}
                            className="btn btn-secondary btn-sm"
                          >
                            Open Parent Order #{task.parentOnchainId}
                          </Link>
                        ) : null}
                        <Link href="/agreements" className="btn btn-secondary btn-sm">
                          Propose Agreement
                        </Link>
                        {task.assignedChildOnchainId ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={busy === `child-order-${task.id}`}
                            onClick={() =>
                              void handleSyncChildOrder(task.id, task.assignedChildOnchainId!)
                            }
                            icon={<RefreshCw className="h-3.5 w-3.5" />}
                          >
                            Refresh Child Order Status
                          </Button>
                        ) : (
                          <div className="flex flex-wrap items-end gap-2">
                            <div>
                              <label
                                htmlFor={`child-order-${task.id}`}
                                className="mb-1 block text-[11px] font-medium text-ink-2"
                              >
                                Child Order ID
                              </label>
                              <input
                                id={`child-order-${task.id}`}
                                type="text"
                                inputMode="numeric"
                                value={childOrderInputs[task.id] ?? ""}
                                onChange={(event) =>
                                  setChildOrderInputs((current) => ({
                                    ...current,
                                    [task.id]: event.target.value,
                                  }))
                                }
                                className="input input-mono mt-0 w-36"
                                placeholder="e.g. 12"
                              />
                            </div>
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={busy === `child-order-${task.id}`}
                              onClick={() => void handleLinkChildOrder(task.id)}
                              icon={<Link2 className="h-3.5 w-3.5" />}
                            >
                              Link Child Order
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {(task.applications?.length ?? 0) > 0 && (
                    <div className="mt-4">
                      <h3 className="text-xs font-semibold tracking-wider text-ink-3">
                        APPLICATIONS ({task.applications?.length})
                      </h3>
                      <ul className="mt-2 space-y-2">
                        {(task.applications ?? []).map((application) => (
                          <ApplicationRow
                            key={application.id}
                            application={application}
                            taskStatus={task.status}
                            busy={busy}
                            onDecision={(decision) =>
                              void handleApplicationDecision(task.id, application.id, decision)
                            }
                          />
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}

      <Modal
        open={detailLoading || Boolean(selectedTask) || Boolean(detailError)}
        onClose={() => {
          setSelectedTask(null);
          setDetailError(null);
          setDetailLoading(false);
        }}
        title={selectedTask?.title ?? "Task details"}
        size="lg"
      >
        {detailLoading && <LoadingSkeleton rows={3} height={64} />}
        {detailError && <ErrorBanner message={detailError} />}
        {selectedTask && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={taskLifecycleBadge(selectedTask)} />
              <span className="rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info">
                {CATEGORY_LABELS[selectedTask.verificationCategory]}
              </span>
              {selectedTask.parentOnchainId ? (
                <span className="text-xs text-ink-3">
                  Parent Order #{selectedTask.parentOnchainId}
                </span>
              ) : null}
            </div>

            {selectedTask.status === "assigned" && selectedTask.assignedProviderAddress && (
              <div className="inset p-3.5 text-xs leading-relaxed text-ink-2">
                {selectedTask.assignedChildOnchainId ? (
                  <>
                    On-chain Child Order #{selectedTask.assignedChildOnchainId} is linked for{" "}
                    <AddressChip address={selectedTask.assignedProviderAddress} />. Escrow and
                    verification are governed by that on-chain Child Order and agreement.
                  </>
                ) : (
                  <>
                    Marketplace acceptance only:{" "}
                    <AddressChip address={selectedTask.assignedProviderAddress} /> was selected,
                    but no on-chain Child Order has been created yet and escrow has not been
                    allocated. The founder must create and link the Child Order to continue.
                  </>
                )}
              </div>
            )}

            <p className="text-[13px] leading-relaxed text-ink-2">{selectedTask.description}</p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="inset p-3.5 text-xs">
                <p className="text-ink-3">Budget</p>
                <p className="mt-1 text-base font-semibold text-ink tabular-nums">
                  {formatAssetAmount(
                    selectedTask.budgetUsdc,
                    taskAssetCode(selectedTask),
                  )}
                </p>
                <p className="mt-1 text-ink-3">
                  Escrow value:{" "}
                  {formatAssetFromStroops(
                    selectedTask.budgetStroops,
                    taskAssetCode(selectedTask),
                  )}
                </p>
              </div>
              <div className="inset p-3.5 text-xs">
                <p className="text-ink-3">Submission deadline</p>
                <p className="mt-1 font-medium text-ink">
                  {formatDateTime(selectedTask.submissionDeadline)}
                </p>
                <p className="mt-1 text-ink-3">
                  Review period: {selectedTask.reviewPeriodHours}h - Revisions:{" "}
                  {selectedTask.revisionAllowance}
                </p>
              </div>
            </div>

            <div className="inset p-3.5 text-xs">
              <p className="text-ink-3">Founder</p>
              <div className="mt-1.5">
                <AddressChip address={selectedTask.founderAddress} />
              </div>
            </div>

            <section>
              <h3 className="text-xs font-semibold tracking-wider text-ink-3">DELIVERABLES</h3>
              <ul className="mt-2 space-y-1.5 text-xs text-ink-2">
                {selectedTask.deliverables.map((deliverable, index) => (
                  <li key={`detail-deliverable-${index}`} className="flex items-start gap-2">
                    <FileSignature className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" />
                    <span>{deliverable}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h3 className="text-xs font-semibold tracking-wider text-ink-3">
                ACCEPTANCE CRITERIA
              </h3>
              <ul className="mt-2 space-y-2">
                {selectedTask.acceptanceCriteria.map((criterion) => (
                  <li key={criterion.criterionKey} className="inset p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-ok" />
                      <span className="font-medium text-ink">{criterion.title}</span>
                      {criterion.required && (
                        <span className="rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-medium text-info">
                          Required
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-ink-2">{criterion.description}</p>
                    {criterion.verificationHint && (
                      <p className="mt-1 text-ink-3">
                        Verification hint: {criterion.verificationHint}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {(selectedTask.isOwner ||
              selectedTask.assignedProviderAddress === address) && (
              <section className="space-y-4 rounded-xl border border-line p-4">
                <div>
                  <h3 className="text-xs font-semibold tracking-wider text-ink-3">
                    DELIVERABLE SUBMISSIONS & REVIEW
                  </h3>
                  {selectedTask.assignedChildOnchainId ? (
                    <p className="mt-1 text-xs text-ink-3">
                      Linked Child Order #{selectedTask.assignedChildOnchainId}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-ink-3">
                      The founder must link the accepted task to its on-chain Child Order first.
                    </p>
                  )}
                </div>

                {deliverablesLoading ? (
                  <LoadingSkeleton rows={2} />
                ) : deliverablesError ? (
                  <ErrorBanner message={deliverablesError} />
                ) : null}
                {deliverableNotice && (
                  <Notice tone="success" title="Deliverable saved">
                    {deliverableNotice}{" "}
                    <Link href="/evidence" className="font-medium underline">
                      Open Evidence
                    </Link>
                  </Notice>
                )}

                {taskDeliverables?.submissions.length ? (
                  <ul className="space-y-2">
                    {taskDeliverables.submissions.map((submission) => (
                      <li key={submission.id} className="inset rounded-lg p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-ink">
                            v{submission.version} · {submission.title}
                          </span>
                          <StatusBadge status={submission.review_status} />
                        </div>
                        <p className="mt-1 text-ink-3">
                          {submission.original_filename} ·{" "}
                          {formatDateTime(submission.created_at)}
                        </p>
                        {submission.description && (
                          <p className="mt-2 whitespace-pre-wrap text-ink-2">
                            {submission.description}
                          </p>
                        )}
                        {submission.evidence_links?.map((link) => (
                          <a
                            key={link}
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 block break-all text-info underline"
                          >
                            {link}
                          </a>
                        ))}
                        <p className="mt-2 break-all font-mono text-[10px] text-ink-3">
                          SHA-256 {submission.sha256_hash}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  !deliverablesLoading && (
                    <p className="text-xs text-ink-3">No deliverables submitted yet.</p>
                  )
                )}

                {taskDeliverables?.founderReviews.map((review) => (
                  <div
                    key={review.id}
                    className="rounded-lg border border-line bg-panel p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink">
                        Founder feedback · submission v{review.submissionVersion}
                      </span>
                      <StatusBadge status={review.verdict} />
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-ink-2">{review.reason}</p>
                  </div>
                ))}
                {taskDeliverables?.latestDecision && (
                  <Notice tone="info" title="Verification decision">
                    {taskDeliverables.latestDecision.overallStatus}:{" "}
                    {taskDeliverables.latestDecision.rationale}
                  </Notice>
                )}

                {!selectedTask.isOwner &&
                  selectedTask.assignedProviderAddress === address && (
                    <form onSubmit={handleSubmitDeliverable} className="space-y-3">
                      <label className="label" htmlFor="task-deliverable-file">
                        Deliverable file (optional)
                      </label>
                      <input
                        id="task-deliverable-file"
                        type="file"
                        accept=".pdf,.json,.txt,.csv,.md,.png,.jpg,.jpeg,.webp,.zip"
                        onChange={(event) =>
                          setDeliverableFile(event.target.files?.[0] ?? null)
                        }
                        className="input"
                        disabled={
                          submittingDeliverable ||
                          selectedTask.status !== "assigned" ||
                          !selectedTask.assignedChildOnchainId
                        }
                      />
                      <div>
                        <label className="label" htmlFor="task-deliverable-description">
                          Description
                        </label>
                        <textarea
                          id="task-deliverable-description"
                          value={deliverableDescription}
                          onChange={(event) =>
                            setDeliverableDescription(event.target.value)
                          }
                          rows={3}
                          maxLength={2000}
                          className="input"
                          placeholder="Summarize the work and relevant acceptance criteria."
                          disabled={
                            submittingDeliverable ||
                            selectedTask.status !== "assigned" ||
                            !selectedTask.assignedChildOnchainId
                          }
                        />
                      </div>
                      <div>
                        <label className="label" htmlFor="task-deliverable-links">
                          Evidence links (one per line)
                        </label>
                        <textarea
                          id="task-deliverable-links"
                          value={deliverableLinks}
                          onChange={(event) => setDeliverableLinks(event.target.value)}
                          rows={2}
                          className="input"
                          placeholder="https://..."
                          disabled={
                            submittingDeliverable ||
                            selectedTask.status !== "assigned" ||
                            !selectedTask.assignedChildOnchainId
                          }
                        />
                      </div>
                      {deliverablesError && (
                        <div role="alert" className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
                          {deliverablesError}
                        </div>
                      )}
                      <div className="flex justify-end">
                        <Button
                          type="submit"
                          variant="primary"
                          loading={submittingDeliverable}
                          disabled={
                            selectedTask.status !== "assigned" ||
                            !selectedTask.assignedChildOnchainId
                          }
                          icon={<Upload className="h-3.5 w-3.5" />}
                        >
                          Submit Deliverables
                        </Button>
                      </div>
                    </form>
                  )}
              </section>
            )}

            {selectedTask.isOwner && (
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-ink-3">
                  APPLICATIONS ({selectedTask.applications?.length ?? 0})
                </h3>
                {(selectedTask.applications?.length ?? 0) === 0 ? (
                  <p className="text-xs text-ink-3">No providers have applied yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {(selectedTask.applications ?? []).map((application) => (
                      <ApplicationRow
                        key={application.id}
                        application={application}
                        taskStatus={selectedTask.status}
                        busy={busy}
                        onDecision={(decision) =>
                          void handleApplicationDecision(selectedTask.id, application.id, decision)
                        }
                      />
                    ))}
                  </ul>
                )}
              </section>
            )}

            {!selectedTask.isOwner &&
              selectedTask.status === "open" &&
              !selectedTask.viewerApplication &&
              address &&
              !isDeadlinePassed(selectedTask.submissionDeadline) && (
                <form onSubmit={handleApply} className="space-y-3">
                  <div>
                    <label htmlFor="task-application-message" className="label">
                      Application message
                    </label>
                    <textarea
                      id="task-application-message"
                      value={applicationMessage}
                      onChange={(e) => setApplicationMessage(e.target.value)}
                      rows={3}
                      className="input"
                      placeholder="Describe your relevant experience and how you will deliver this task."
                    />
                  </div>
                  {applyError && (
                    <div role="alert" className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
                      {applyError}
                    </div>
                  )}
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      variant="primary"
                      loading={busy === `apply-${selectedTask.id}`}
                      icon={<Send className="h-3.5 w-3.5" />}
                    >
                      Apply to task
                    </Button>
                  </div>
                </form>
              )}

            {!selectedTask.isOwner && selectedTask.viewerApplication && (
              <Notice tone="info" title="Application status">
                Status:{" "}
                <strong className="font-medium">{selectedTask.viewerApplication.status}</strong>.{" "}
                {selectedTask.viewerApplication.status === "pending"
                  ? "The founder will review your application and accept or reject it."
                  : selectedTask.viewerApplication.status === "accepted"
                    ? selectedTask.assignedChildOnchainId
                      ? `The founder linked on-chain Child Order #${selectedTask.assignedChildOnchainId}. Check Provider Desk for agreement and evidence steps.`
                      : "The founder accepted your application in the marketplace. The on-chain Child Order has not been created or linked yet."
                    : "This application is no longer active."}
              </Notice>
            )}

            {!selectedTask.isOwner && !address && selectedTask.status === "open" && (
              <Notice tone="info" title="Connect your provider wallet">
                Connect a Stellar wallet in the header to apply to this task.
              </Notice>
            )}

            {!selectedTask.isOwner &&
              selectedTask.status === "open" &&
              !selectedTask.viewerApplication &&
              isDeadlinePassed(selectedTask.submissionDeadline) && (
                <Notice tone="info" title="Deadline passed">
                  This task&apos;s submission deadline has passed and it is no longer accepting
                  applications.
                </Notice>
              )}
          </div>
        )}
      </Modal>

      <Modal
        open={publishOpen}
        onClose={() => (publishing ? undefined : setPublishOpen(false))}
        title="Publish an open task"
        size="lg"
      >
        <form onSubmit={handlePublish} className="space-y-4">
          <div>
            <label htmlFor="task-parent" className="label">
              Funded parent order
            </label>
            <select
              id="task-parent"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="input mt-0"
              required
            >
              <option value="">Select an eligible parent order</option>
              {eligibleParents.map((parent) => {
                const parentAsset = resolveOrderAsset(parent).code;
                return (
                  <option key={parent.id} value={parent.id}>
                    Parent #{parent.id} - {parent.unallocated_budget_usdc} {parentAsset}{" "}
                    available
                  </option>
                );
              })}
            </select>
            <p className="field-hint">
              {eligibleParents.length === 0
                ? "No active parent orders owned by your connected wallet have funded, unallocated escrow. Create and fund a parent order first."
                : selectedParent
                  ? `Task listings cannot exceed the parent's unallocated escrow (${selectedParent.unallocated_budget_usdc} ${resolveOrderAsset(selectedParent).code}). Tasks inherit the Parent Order asset and cannot be mixed.`
                  : "Only active parent orders owned by your connected wallet with funded, unallocated escrow can back a task listing."}
            </p>
          </div>

          <div>
            <label htmlFor="task-title" className="label">
              Task title
            </label>
            <input
              id="task-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="input"
              placeholder="Build a verification report"
              required
            />
          </div>

          <div>
            <label htmlFor="task-description" className="label">
              Description
            </label>
            <textarea
              id="task-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="input"
              placeholder="Explain the work, context and expected outcome."
              required
            />
          </div>

          <div>
            <label htmlFor="task-deliverables" className="label">
              Deliverables (one per line)
            </label>
            <textarea
              id="task-deliverables"
              value={deliverablesText}
              onChange={(e) => setDeliverablesText(e.target.value)}
              rows={3}
              className="input"
              placeholder={"Final report\nSupporting evidence bundle"}
              required
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="label">Acceptance criteria</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  setCriteria((current) => [
                    ...current,
                    {
                      criterionKey: `criterion_${current.length + 1}`,
                      title: "",
                      description: "",
                      required: true,
                    },
                  ])
                }
              >
                <Plus className="h-3 w-3" /> Add criterion
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {criteria.map((criterion, index) => (
                <div key={index} className="inset space-y-2 p-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={criterion.criterionKey}
                      onChange={(e) => updateCriterion(index, { criterionKey: e.target.value })}
                      className="input input-mono mt-0"
                      placeholder="criterion_key"
                      aria-label={`Criterion ${index + 1} key`}
                    />
                    <input
                      type="text"
                      value={criterion.title}
                      onChange={(e) => updateCriterion(index, { title: e.target.value })}
                      className="input mt-0"
                      placeholder="Criterion title"
                      aria-label={`Criterion ${index + 1} title`}
                    />
                  </div>
                  <textarea
                    value={criterion.description}
                    onChange={(e) => updateCriterion(index, { description: e.target.value })}
                    className="input mt-0"
                    rows={2}
                    placeholder="How this criterion will be verified"
                    aria-label={`Criterion ${index + 1} description`}
                  />
                  {criteria.length > 1 && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          setCriteria((current) => current.filter((_, idx) => idx !== index))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="task-budget" className="label">
                Budget (
                {selectedParent
                  ? resolveOrderAsset(selectedParent).code
                  : "Parent Order asset"}
                )
              </label>
              <input
                id="task-budget"
                type="text"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="input input-mono mt-0"
                inputMode="decimal"
                placeholder="10.00"
                required
              />
            </div>
            <div>
              <label htmlFor="task-deadline" className="label">
                Deadline (days)
              </label>
              <input
                id="task-deadline"
                type="number"
                min={1}
                value={deadlineDays}
                onChange={(e) => setDeadlineDays(e.target.value)}
                className="input input-mono mt-0"
                required
              />
            </div>
            <div>
              <label htmlFor="task-review-hours" className="label">
                Review period (hours)
              </label>
              <input
                id="task-review-hours"
                type="number"
                min={1}
                max={720}
                value={reviewHours}
                onChange={(e) => setReviewHours(e.target.value)}
                className="input input-mono mt-0"
              />
            </div>
            <div>
              <label htmlFor="task-revisions" className="label">
                Revisions allowed
              </label>
              <input
                id="task-revisions"
                type="number"
                min={0}
                max={20}
                value={revisionAllowance}
                onChange={(e) => setRevisionAllowance(e.target.value)}
                className="input input-mono mt-0"
              />
            </div>
          </div>

          <div>
            <label htmlFor="task-category" className="label">
              Verification category
            </label>
            <select
              id="task-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as VerificationCategory)}
              className="input mt-0"
            >
              {CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          </div>

          <div className="inset p-3 text-xs leading-relaxed text-ink-3">
            Publishing a task creates a discoverable listing only. Escrow remains in the funded parent
            order until you accept a provider, create the on-chain child order, and mutually confirm an
            agreement.
          </div>

          {publishError && (
            <div role="alert" className="rounded-lg bg-bad-soft p-3 text-xs text-bad">
              {publishError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPublishOpen(false)}
              disabled={publishing}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={publishing}>
              {publishing ? "Publishing..." : "Publish task"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
