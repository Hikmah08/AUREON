import type {
  AgreementDetailRecord,
  AgreementRecord,
  AiVerificationReport,
  AssetCode,
  AssetOverviewTotals,
  AuthSession,
  ChildOrder,
  ContractMetadata,
  DeadlinesResponse,
  DisputeDetailResponse,
  DisputeListItem,
  DisputeResolution,
  EnhancedDisputeRecord,
  EvidenceChildResponse,
  EvidenceIntegrityResponse,
  EvidenceRecord,
  FounderReviewRecord,
  HealthResponse,
  HorizonTransactionSummary,
  McpTool,
  OpenTaskDetail,
  OpenTaskSummary,
  ProviderTaskApplication,
  TaskApplication,
  OnchainParticipant,
  OverviewMetrics,
  ParentActivityResponse,
  ParentAssetIntentChallenge,
  ParentOrder,
  PreparedTransaction,
  RegisteredAgent,
  ReputationProfile,
  StellarHealthResponse,
  SubmittedTransactionResult,
  TaskDeliverablesResponse,
  VerificationCategory,
  VerificationChildResponse,
  VerificationDecisionRecord,
  VerificationStatusResponse,
} from "./types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

const API_ORIGIN = API_BASE.replace(/\/api\/?$/, "");

export const CONTRACT_ID =
  process.env.NEXT_PUBLIC_STELLAR_CONTRACT_ID ||
  "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH";

export const USDC_CONTRACT_ID =
  process.env.NEXT_PUBLIC_STELLAR_USDC_CONTRACT_ID ||
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

export const XLM_CONTRACT_ID =
  process.env.NEXT_PUBLIC_STELLAR_XLM_CONTRACT_ID ||
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

export const ASSET_CODES = ["USDC", "XLM"] as const;

export const ASSET_CONTRACT_IDS: Record<AssetCode, string> = {
  USDC: USDC_CONTRACT_ID,
  XLM: XLM_CONTRACT_ID,
};

export const EXPLORER_BASE =
  process.env.NEXT_PUBLIC_STELLAR_EXPLORER_URL ||
  "https://stellar.expert/explorer/testnet";

export const EXPECTED_NETWORK = (
  process.env.NEXT_PUBLIC_STELLAR_NETWORK || "testnet"
).toUpperCase();

export const EXPECTED_NETWORK_PASSPHRASE =
  process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE ||
  "Test SDF Network ; September 2015";

/* -------------------------------------------------------------------------- */
/* Core request machinery                                                      */
/* -------------------------------------------------------------------------- */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type UnauthorizedHandler = () => void;

let authToken: string | null = null;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** Sets the bearer token attached automatically to protected API requests. */
export function setApiAuthToken(token: string | null) {
  authToken = token;
}

export function getApiAuthToken(): string | null {
  return authToken;
}

/** Registers a callback invoked when a token-authenticated request returns 401. */
export function setApiUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler;
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  token?: string | null;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: unknown };
  meta?: Record<string, unknown>;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const token = options.token !== undefined ? options.token : authToken;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.headers ?? {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? "GET",
      headers,
      body,
      cache: "no-store",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      `Unable to reach the AUREON API at ${API_BASE}. Verify the backend is running.`,
      0,
      "NETWORK_ERROR",
    );
  }

  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;

  if (!response.ok || !payload?.success) {
    if (response.status === 401 && token) {
      unauthorizedHandler?.();
    }
    const message =
      payload?.error?.message ||
      `Request failed with status ${response.status} (${response.statusText || path})`;
    throw new ApiError(
      message,
      response.status,
      payload?.error?.code ?? `HTTP_${response.status}`,
      payload?.error?.details,
    );
  }

  return payload.data as T;
}

/** Lets components that mount together share one request instead of repeating it. */
const inFlight = new Map<string, Promise<unknown>>();

function sharedRequest<T>(path: string): Promise<T> {
  // Scope the in-flight cache to the active bearer token so a wallet switch can
  // never reuse a request started by a different account.
  const key = `${getApiAuthToken() ?? "anonymous"}:${path}`;
  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending) return pending;
  const request = apiRequest<T>(path).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

/* -------------------------------------------------------------------------- */
/* Typed API surface                                                           */
/* -------------------------------------------------------------------------- */

export const api = {
  /* ---------------- Health & metadata ---------------- */
  getHealth: () => apiRequest<HealthResponse>("/health"),
  getStellarHealth: () => apiRequest<StellarHealthResponse>("/stellar/health"),
  getContract: () => apiRequest<ContractMetadata>("/contract"),

  /* ---------------- Overview, parent & child orders ---------------- */
  getOverview: (options?: { fresh?: boolean }) =>
    options?.fresh
      ? apiRequest<OverviewMetrics>("/overview")
      : sharedRequest<OverviewMetrics>("/overview"),
  getPublicStats: () => sharedRequest<OverviewMetrics>("/stats"),

  listParents: (params?: { status?: string; owner?: string; limit?: number }) =>
    apiRequest<ParentOrder[]>(`/parents${qs({ limit: 100, ...params })}`),
  getParent: (id: number) =>
    apiRequest<ParentOrder>(`/parents/${id}?includeChildren=true`),
  getParentActivity: (id: number) =>
    apiRequest<ParentActivityResponse>(`/parents/${id}/activity`),

  listChildren: (params?: { parentId?: number; provider?: string; status?: string }) =>
    apiRequest<ChildOrder[]>(`/children${qs({ limit: 100, ...params })}`),
  getChild: (id: number) => apiRequest<ChildOrder>(`/children/${id}`),

  /* ---------------- Auth ---------------- */
  getAuthChallenge: (walletAddress: string) =>
    apiRequest<{
      walletAddress: string;
      nonce: string;
      message: string;
      expiresAt: string;
      transactionXdr?: string;
    }>("/auth/challenge", { method: "POST", body: { walletAddress }, token: null }),
  verifyAuthChallenge: (payload: {
    walletAddress: string;
    nonce: string;
    signature?: string;
    signedXdr?: string;
  }) =>
    apiRequest<{ token: string; expiresAt: string; walletAddress: string }>("/auth/verify", {
      method: "POST",
      body: payload,
      token: null,
    }),
  getAuthMe: () => apiRequest<AuthSession>("/auth/me"),

  /* ---------------- Transactions (prepare unsigned XDR) ---------------- */
  prepareCreateParent: (input: {
    owner: string;
    approver: string;
    totalBudgetUsdc: string;
    assetCode: AssetCode;
    assetTokenAddress?: string;
  }) =>
    apiRequest<PreparedTransaction>("/parents", {
      method: "POST",
      body: input,
    }),

  prepareCreateChild: (input: {
    parentId: number;
    sourceAccount: string;
    provider: string;
    budgetUsdc: string;
  }) =>
    apiRequest<PreparedTransaction>("/children", {
      method: "POST",
      body: input,
    }),

  prepareFundParent: (
    parentId: number,
    sourceAccount: string,
    amount?: {
      amountUsdc?: string;
      assetCode?: AssetCode;
      tokenAddress?: string;
    },
  ) =>
    apiRequest<PreparedTransaction>(`/parents/${parentId}/fund`, {
      method: "POST",
      body: {
        sourceAccount,
        ...(amount?.amountUsdc ? { amountUsdc: amount.amountUsdc } : {}),
        ...(amount?.assetCode ? { assetCode: amount.assetCode } : {}),
        ...(amount?.tokenAddress ? { tokenAddress: amount.tokenAddress } : {}),
      },
    }),

  prepareRefundParent: (parentId: number, sourceAccount: string) =>
    apiRequest<PreparedTransaction>(`/parents/${parentId}/refund`, {
      method: "POST",
      body: { sourceAccount },
    }),

  prepareCloseParent: (parentId: number, sourceAccount: string) =>
    apiRequest<PreparedTransaction>(`/parents/${parentId}/close`, {
      method: "POST",
      body: { sourceAccount },
    }),

  prepareSubmitWork: (childId: number, sourceAccount: string, evidenceHash: string) =>
    apiRequest<PreparedTransaction>(`/children/${childId}/submit`, {
      method: "POST",
      body: { sourceAccount, evidenceHash },
    }),

  prepareAcceptWork: (childId: number, sourceAccount: string) =>
    apiRequest<PreparedTransaction>(`/children/${childId}/accept`, {
      method: "POST",
      body: { sourceAccount },
    }),

  prepareRejectWork: (childId: number, sourceAccount: string, reason: string) =>
    apiRequest<PreparedTransaction>(`/children/${childId}/reject`, {
      method: "POST",
      body: { sourceAccount, reason },
    }),

  prepareCancelChild: (childId: number, sourceAccount: string) =>
    apiRequest<PreparedTransaction>(`/children/${childId}/cancel`, {
      method: "POST",
      body: { sourceAccount },
    }),

  prepareSettleChild: (childId: number, sourceAccount: string) =>
    apiRequest<PreparedTransaction>(`/children/${childId}/settle`, {
      method: "POST",
      body: { sourceAccount },
    }),

  /* ---------------- Disputes ---------------- */
  listDisputes: () => apiRequest<DisputeListItem[]>("/disputes"),
  listEnhancedDisputes: (childId?: number) =>
    apiRequest<EnhancedDisputeRecord[]>(`/disputes/enhanced${qs({ childId })}`),
  getDisputeDetail: (childId: number) =>
    apiRequest<DisputeDetailResponse>(`/disputes/${childId}`),

  prepareRaiseDispute: (
    childId: number,
    sourceAccount: string,
    reason: string,
    evidenceRefs?: string[],
  ) =>
    apiRequest<PreparedTransaction>(`/disputes/${childId}/raise`, {
      method: "POST",
      body: {
        sourceAccount,
        reason,
        ...(evidenceRefs && evidenceRefs.length > 0 ? { evidenceRefs } : {}),
      },
    }),

  prepareResolveDispute: (
    childId: number,
    sourceAccount: string,
    resolution: DisputeResolution,
  ) =>
    apiRequest<PreparedTransaction>(`/disputes/${childId}/resolve`, {
      method: "POST",
      body: { sourceAccount, resolution },
    }),

  resolveDisputeDecision: (
    childId: number,
    payload: {
      disputeId: string;
      outcome:
        | "release_payment"
        | "uphold_rejection"
        | "partial_settlement"
        | "request_evidence"
        | "independent_human_review";
      reason: string;
    },
  ) =>
    apiRequest<{ dispute: EnhancedDisputeRecord; decision: VerificationDecisionRecord }>(
      `/disputes/${childId}/resolve-decision`,
      { method: "POST", body: payload },
    ),

  /* ---------------- Agreements ---------------- */
  listAgreements: (filters?: {
    ownerAddress?: string;
    providerAddress?: string;
    parentOnchainId?: number;
    status?: string;
  }) => apiRequest<AgreementRecord[]>(`/agreements${qs({ ...filters })}`),
  getAgreement: (id: string) =>
    apiRequest<AgreementDetailRecord>(`/agreements/${id}`),
  getAgreementByChild: (childId: number) =>
    apiRequest<AgreementRecord>(`/agreements/child/${childId}`),
  createAgreement: (payload: {
    parentOnchainId: number;
    childOnchainId?: number | null;
    ownerAddress: string;
    providerAddress: string;
    approverAddress: string;
    title: string;
    description: string;
    deliverables: string[];
    acceptanceCriteria: Array<{
      criterionKey: string;
      title: string;
      description: string;
      required: boolean;
    }>;
    budgetUsdc: string;
    paymentAsset?: string;
    assetCode?: AssetCode;
    submissionDeadline: string;
    reviewPeriodHours?: number;
    revisionAllowance?: number;
    revisionWindowHours?: number;
    verificationCategory?: VerificationCategory;
  }) => apiRequest<AgreementRecord>("/agreements", { method: "POST", body: payload }),
  confirmAgreement: (id: string, comment?: string) =>
    apiRequest<AgreementRecord>(`/agreements/${id}/confirm`, {
      method: "POST",
      body: { ...(comment ? { comment } : {}) },
    }),
  amendAgreement: (
    id: string,
    payload: {
      changeSummary: string;
      title?: string;
      description?: string;
      deliverables?: string[];
      acceptanceCriteria?: Array<{
        criterionKey: string;
        title: string;
        description: string;
        required: boolean;
      }>;
      budgetStroops?: string;
      submissionDeadline?: string;
      reviewPeriodHours?: number;
      revisionAllowance?: number;
      revisionWindowHours?: number;
      verificationCategory?: VerificationCategory;
    },
  ) =>
    apiRequest<AgreementRecord>(`/agreements/${id}/amend`, {
      method: "POST",
      body: payload,
    }),
  activateAgreement: (id: string, childOnchainId?: number) =>
    apiRequest<AgreementRecord>(`/agreements/${id}/activate`, {
      method: "POST",
      body: childOnchainId ? { childOnchainId } : {},
    }),

  /* ---------------- Explore Tasks ---------------- */
  listOpenTasks: (params?: {
    search?: string;
    category?: VerificationCategory;
    sort?: "recent" | "deadline" | "budget_high" | "budget_low";
  }) => apiRequest<OpenTaskSummary[]>(`/tasks${qs({ ...params })}`),
  getOpenTask: (taskId: string) =>
    apiRequest<OpenTaskDetail>(`/tasks/${encodeURIComponent(taskId)}`),
  listMyOpenTasks: () => apiRequest<OpenTaskDetail[]>("/tasks/mine"),
  listMyTaskApplications: () =>
    apiRequest<ProviderTaskApplication[]>("/tasks/applications/mine"),
  createOpenTask: (payload: {
    parentOnchainId: number;
    title: string;
    description: string;
    deliverables: string[];
    acceptanceCriteria: Array<{
      criterionKey: string;
      title: string;
      description: string;
      required: boolean;
      verificationHint?: string;
    }>;
    budgetUsdc: string;
    submissionDeadline: string;
    reviewPeriodHours?: number;
    revisionAllowance?: number;
    revisionWindowHours?: number;
    verificationCategory?: VerificationCategory;
  }) => apiRequest<OpenTaskDetail>("/tasks", { method: "POST", body: payload }),
  applyToOpenTask: (taskId: string, message: string) =>
    apiRequest<TaskApplication>(`/tasks/${encodeURIComponent(taskId)}/applications`, {
      method: "POST",
      body: { message },
    }),
  acceptTaskApplication: (taskId: string, applicationId: string) =>
    apiRequest<OpenTaskDetail>(
      `/tasks/${encodeURIComponent(taskId)}/applications/${encodeURIComponent(applicationId)}/accept`,
      { method: "POST", body: {} },
    ),
  rejectTaskApplication: (taskId: string, applicationId: string) =>
    apiRequest<OpenTaskDetail>(
      `/tasks/${encodeURIComponent(taskId)}/applications/${encodeURIComponent(applicationId)}/reject`,
      { method: "POST", body: {} },
    ),
  cancelOpenTask: (taskId: string) =>
    apiRequest<OpenTaskDetail>(`/tasks/${encodeURIComponent(taskId)}/cancel`, {
      method: "POST",
      body: {},
    }),
  linkOpenTaskChildOrder: (taskId: string, childOnchainId: number) =>
    apiRequest<OpenTaskDetail>(`/tasks/${encodeURIComponent(taskId)}/child-order`, {
      method: "POST",
      body: { childOnchainId },
    }),
  getTaskDeliverables: (taskId: string) =>
    apiRequest<TaskDeliverablesResponse>(
      `/tasks/${encodeURIComponent(taskId)}/deliverables`,
    ),
  submitTaskDeliverable: (taskId: string, formData: FormData, token?: string) =>
    apiRequest<EvidenceRecord>(
      `/tasks/${encodeURIComponent(taskId)}/deliverables`,
      { method: "POST", formData, ...(token ? { token } : {}) },
    ),

  /* ---------------- Verification ---------------- */
  getVerificationStatus: (childId?: number) =>
    apiRequest<VerificationStatusResponse>(`/verifications/status${qs({ childId })}`),
  getChildVerification: (childId: number) =>
    apiRequest<VerificationChildResponse>(`/verifications/child/${childId}`),
  submitFounderReview: (
    childId: number,
    payload: {
      submissionVersion: number;
      verdict: "APPROVED" | "REJECTED";
      reason: string;
      unmetCriteria?: string[];
      evidenceRefs?: string[];
      isReassessment?: boolean;
    },
  ) =>
    apiRequest<{ review: FounderReviewRecord; decision: VerificationDecisionRecord }>(
      `/verifications/child/${childId}/founder-review`,
      { method: "POST", body: payload },
    ),
  runAiVerification: (
    childId: number,
    payload?: {
      submissionVersion?: number;
      category?: VerificationCategory;
      forceRetry?: boolean;
    },
  ) =>
    apiRequest<{
      job: { id: string; status: string; lastError: string | null };
      report: AiVerificationReport | null;
      decision: VerificationDecisionRecord;
      deduplicated: boolean;
    }>(`/verifications/child/${childId}/run-ai`, {
      method: "POST",
      body: payload ?? {},
    }),

  /* ---------------- Deadlines ---------------- */
  getDeadlines: (childId?: number) =>
    apiRequest<DeadlinesResponse>(`/deadlines${qs({ childId })}`),
  sweepDeadlines: () =>
    apiRequest<{ checked: number; reminded: number; missed: number }>(
      "/deadlines/sweep",
      { method: "POST", body: {} },
    ),

  /* ---------------- Reputation ---------------- */
  getReputation: (address: string) =>
    apiRequest<ReputationProfile>(`/reputation/${address}`),

  /* ---------------- Evidence ---------------- */
  listEvidence: (childId?: number) =>
    apiRequest<{ records: EvidenceRecord[]; allowedMimeTypes: string[] }>(
      `/evidence${qs({ childId })}`,
    ),
  getChildEvidence: (childId: number) =>
    apiRequest<EvidenceChildResponse>(`/evidence/child/${childId}`),
  getEvidence: (id: string) => apiRequest<EvidenceRecord>(`/evidence/${id}`),
  verifyEvidence: (id: string) =>
    apiRequest<EvidenceIntegrityResponse>(`/evidence/${id}/verify`, {
      method: "POST",
      body: {},
    }),
  uploadEvidence: (formData: FormData, onProgress?: (percent: number) => void) =>
    new Promise<EvidenceRecord>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_BASE}/evidence`);
      if (authToken) xhr.setRequestHeader("Authorization", `Bearer ${authToken}`);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
      xhr.onerror = () =>
        reject(new ApiError("Evidence upload failed — the API is unreachable.", 0, "NETWORK_ERROR"));
      xhr.onload = () => {
        let body: ApiEnvelope<EvidenceRecord> | null = null;
        try {
          body = JSON.parse(xhr.responseText) as ApiEnvelope<EvidenceRecord>;
        } catch {
          body = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && body?.success && body.data) {
          resolve(body.data);
        } else {
          if (xhr.status === 401 && authToken) unauthorizedHandler?.();
          reject(
            new ApiError(
              body?.error?.message || `Upload failed with status ${xhr.status}`,
              xhr.status,
              body?.error?.code ?? `HTTP_${xhr.status}`,
            ),
          );
        }
      };
      xhr.send(formData);
    }),
  downloadEvidence: async (id: string): Promise<{ blob: Blob; filename: string; sha256: string | null }> => {
    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    let response: Response;
    try {
      response = await fetch(`${API_BASE}/evidence/${id}/download`, {
        headers,
        cache: "no-store",
      });
    } catch {
      throw new ApiError("Unable to reach the AUREON API.", 0, "NETWORK_ERROR");
    }
    if (!response.ok) {
      if (response.status === 401 && authToken) unauthorizedHandler?.();
      throw new ApiError(
        `Download failed with status ${response.status}`,
        response.status,
        `HTTP_${response.status}`,
      );
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const match = disposition.match(/filename="([^"]+)"/i);
    return {
      blob,
      filename: match?.[1] || `${id}.bin`,
      sha256: response.headers.get("X-Content-SHA256"),
    };
  },

  /* ---------------- Transactions (submission & history) ---------------- */
  listTransactions: (limit = 50, options?: { fresh?: boolean }) => {
    const path = `/transactions${qs({ limit })}`;
    return options?.fresh
      ? apiRequest<{
          source: string;
          contractExplorerUrl: string;
          items: HorizonTransactionSummary[];
        }>(path)
      : sharedRequest<{
          source: string;
          contractExplorerUrl: string;
          items: HorizonTransactionSummary[];
        }>(path);
  },

  getTransactionStatus: (txHash: string) =>
    apiRequest<SubmittedTransactionResult>(`/transactions/${encodeURIComponent(txHash)}`),

  getAccountTransactions: (address: string, limit = 20) =>
    apiRequest<{
      address: string;
      explorerUrl: string;
      items: HorizonTransactionSummary[];
    }>(`/transactions/account/${address}${qs({ limit })}`),

  getBalance: (
    address: string,
    options?: { assetCode?: AssetCode; tokenAddress?: string },
  ) =>
    apiRequest<{
      tokenAddress: string;
      assetCode?: AssetCode;
      accountAddress: string;
      balanceStroops: string;
      balanceUsdc: string;
    }>(
      `/balances/${address}${qs({
        assetCode: options?.assetCode,
        tokenAddress: options?.tokenAddress,
      })}`,
    ),

  submitSignedTx: (payload: {
    signedXdr: string;
    operation: string;
    parentId?: number;
    childId?: number;
    senderAddress?: string;
    recipientAddress?: string;
    amountStroops?: string;
    assetCode?: AssetCode;
    assetTokenAddress?: string;
    assetIntent?: {
      nonce: string;
      expiresAt: string;
      signature?: string;
      signedChallengeXdr?: string;
    };
    waitForConfirmation?: boolean;
    disputeReason?: string;
    disputeEvidenceRefs?: string[];
  }) =>
    apiRequest<SubmittedTransactionResult>("/transactions/submit", {
      method: "POST",
      body: payload,
    }),

  createParentAssetIntent: (payload: {
    signedXdr: string;
    assetCode: AssetCode;
    assetTokenAddress: string;
  }) =>
    apiRequest<ParentAssetIntentChallenge>("/transactions/asset-intent", {
      method: "POST",
      body: payload,
    }),

  /* ---------------- Agents ---------------- */
  listAgents: (params?: { role?: string; status?: string }) =>
    apiRequest<{
      registeredAgents: RegisteredAgent[];
      onchainParticipants: OnchainParticipant[];
      databaseAvailable: boolean;
    }>(`/agents${qs({ limit: 100, ...params })}`),
  registerAgent: (payload: {
    name: string;
    walletAddress: string;
    role: "orchestrator" | "provider" | "approver" | "validator" | "external";
    description?: string;
    endpointUrl?: string;
    a2aCardUrl?: string;
    capabilities?: string[];
  }) => apiRequest<RegisteredAgent>("/agents", { method: "POST", body: payload }),
  updateAgent: (
    id: string,
    payload: {
      name?: string;
      status?: "active" | "paused" | "retired";
      description?: string | null;
      endpointUrl?: string | null;
      capabilities?: string[];
    },
  ) => apiRequest<RegisteredAgent>(`/agents/${id}`, { method: "PATCH", body: payload }),
  getAgentActivity: (address: string) =>
    apiRequest<{
      address: string;
      ownedParents: ParentOrder[];
      approvedParents: ParentOrder[];
      assignedChildren: ChildOrder[];
    }>(`/agents/${address}/activity`),

  /* ---------------- Interoperability ---------------- */
  getMcpTools: () =>
    apiRequest<{
      protocol: string;
      version: string;
      tools: McpTool[];
      authorizationPolicy: string;
    }>("/mcp/tools"),

  callMcpTool: async (
    method: "tools/call" | "tools/list" | "initialize",
    params?: Record<string, unknown>,
  ) => {
    const response = await fetch(`${API_BASE}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method,
        params: params ?? {},
      }),
    });
    return (await response.json().catch(() => null)) as unknown;
  },

  getA2ATasks: () =>
    apiRequest<{
      agentCard: Record<string, unknown>;
      tasks: Array<{
        id: string;
        parentId: string;
        status: { state: string; onchainStatus: string };
        provider: string;
        budgetUsdc: string;
        assetCode?: AssetCode;
        assetTokenAddress?: string;
        evidenceHash: string | null;
      }>;
    }>("/a2a/tasks"),

  getAgentCard: async (): Promise<Record<string, unknown>> => {
    const response = await fetch(`${API_ORIGIN}/.well-known/agent.json`, {
      cache: "no-store",
    });
    if (!response.ok) throw new ApiError("Agent card unavailable.", response.status, "HTTP_ERROR");
    return (await response.json()) as Record<string, unknown>;
  },
};

/* -------------------------------------------------------------------------- */
/* Formatting helpers (unit-tested)                                            */
/* -------------------------------------------------------------------------- */

export function shortAddress(value?: string | null, start = 6, end = 5): string {
  if (!value) return "—";
  if (value.length <= start + end + 3) return value;
  return `${value.slice(0, start)}…${value.slice(-end)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatUsdcFromStroops(raw?: string | number | bigint): string {
  const num = Number(raw ?? 0);
  if (!Number.isFinite(num)) return "0.00";
  return (num / 10_000_000).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Formats a 7-decimal Stellar asset amount without assuming the ticker. */
export function formatAmountFromStroops(raw?: string | number | bigint): string {
  return formatUsdcFromStroops(raw);
}

export function formatAssetFromStroops(
  raw: string | number | bigint | undefined,
  assetCode: AssetCode,
): string {
  return `${formatAmountFromStroops(raw)} ${assetCode}`;
}

export function formatAssetAmount(
  amount: string | null | undefined,
  assetCode: AssetCode,
): string {
  return `${amount ?? "0.00"} ${assetCode}`;
}

export function isAssetCode(value: unknown): value is AssetCode {
  return value === "USDC" || value === "XLM";
}

export function assetCodeForToken(tokenAddress?: string | null): AssetCode {
  const value = tokenAddress?.trim();
  if (value && value === XLM_CONTRACT_ID) return "XLM";
  if (value && value === USDC_CONTRACT_ID) return "USDC";
  return "USDC";
}

export function tokenForAsset(assetCode: AssetCode): string {
  return assetCode === "XLM" ? XLM_CONTRACT_ID : USDC_CONTRACT_ID;
}

export function resolveOrderAsset(order: {
  asset_code?: string | null;
  asset_token_address?: string | null;
  token_address?: string | null;
}): { code: AssetCode; token: string } {
  const tokenHint = order.asset_token_address ?? order.token_address ?? null;
  const inferred = assetCodeForToken(tokenHint);
  const code: AssetCode = isAssetCode(order.asset_code)
    ? order.asset_code
    : inferred;
  const token =
    order.asset_token_address ??
    (order.token_address && assetCodeForToken(order.token_address) === code
      ? order.token_address
      : tokenForAsset(code));
  return { code, token };
}

export function resolveAgreementAsset(paymentAsset?: string | null): AssetCode {
  return assetCodeForToken(paymentAsset);
}

export function getOverviewAssetTotals(
  overview: OverviewMetrics,
): Record<AssetCode, AssetOverviewTotals> {
  const existing = overview.assets;
  if (
    existing &&
    existing.USDC &&
    existing.XLM
  ) {
    return existing;
  }
  const empty = (assetCode: AssetCode): AssetOverviewTotals => ({
    assetCode,
    totalBudgetStroops: "0",
    totalFundedStroops: "0",
    totalAllocatedStroops: "0",
    totalSettledStroops: "0",
    totalRefundedStroops: "0",
    totalEscrowRemainingStroops: "0",
    totalBudget: "0.00",
    totalFunded: "0.00",
    totalAllocated: "0.00",
    totalSettled: "0.00",
    totalRefunded: "0.00",
    totalEscrowRemaining: "0.00",
  });
  const usdc = existing?.USDC ?? {
    ...empty("USDC"),
    totalBudgetStroops: overview.totalBudgetStroops,
    totalFundedStroops: overview.totalFundedStroops,
    totalAllocatedStroops: overview.totalAllocatedStroops,
    totalSettledStroops: overview.totalSettledStroops,
    totalRefundedStroops: overview.totalRefundedStroops,
    totalEscrowRemainingStroops: overview.totalEscrowRemainingStroops,
    totalBudget: overview.totalBudgetUsdc,
    totalFunded: overview.totalFundedUsdc,
    totalAllocated: overview.totalAllocatedUsdc,
    totalSettled: overview.totalSettledUsdc,
    totalRefunded: overview.totalRefundedUsdc,
    totalEscrowRemaining: overview.totalEscrowRemainingUsdc,
  };
  return {
    USDC: usdc,
    XLM: existing?.XLM ?? empty("XLM"),
  };
}

export function isValidStellarAddress(value: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(value.trim());
}

export function isValidTxHash(value: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value.trim());
}

export function isValidSha256(value: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value.trim());
}

export function isPositiveUsdc(value: string): boolean {
  return /^(?:0|[1-9]\d*)(?:\.\d{1,7})?$/.test(value.trim()) && Number(value) > 0;
}

export function isPositiveAssetAmount(value: string): boolean {
  return isPositiveUsdc(value);
}
