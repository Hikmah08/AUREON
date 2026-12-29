import { test, expect, type Page, type Route } from "@playwright/test";

const CONTRACT_ID = "CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH";
const USDC_ID = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const XLM_ID = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const OWNER = "GCQLIV2IRXOYH63BFJ4PPPWH4HDNS446WXL7RVDQ5JBE6XYDEV33G5YQ";
const APPROVER = "GCP6SNDU5CSGLP6AVLYGHXBEHLEM3RDT56LBPBB6LC2NHIPUQUEPOJXD";
const PROVIDER_A = "GAC55QXQXWHMAYRVQJ3QNFMTTLZD2FFBEMKLULARWUNSFFS7UGLCUUJC";
const PROVIDER_B = "GDNPEEJ27ZDA43RKTO3SLTTHFM7423M3OKPINMNXWQLGMEQD5CG6C7OV";
const MOCK_TOKEN = "mock-session-token";
const EV_1_ID = "33333333-3333-4333-8333-333333333333";
const DISPUTE_ID = "44444444-4444-4444-8444-444444444444";

const PREPARED_TX = (operation: string, sourceAccount = OWNER, extra: Record<string, unknown> = {}) => ({
  operation,
  contractId: CONTRACT_ID,
  network: "testnet",
  networkPassphrase: "Test SDF Network ; September 2015",
  sourceAccount,
  requiredSigner: sourceAccount,
  requiredRole: "owner",
  xdr: "AAAA_MOCK_UNSIGNED_XDR",
  estimatedFeeStroops: "100",
  simulationResult: { ok: true },
  latestLedger: 6334000,
  expiresInSeconds: 300,
  ...extra,
});

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

const PARENT_2 = {
  id: 2,
  owner: OWNER,
  approver: APPROVER,
  total_budget: "200000000",
  funded_amount: "200000000",
  allocated_budget: "140000000",
  settled_amount: "140000000",
  refunded_amount: "60000000",
  unallocated_budget: "60000000",
  remaining_escrow: "0",
  open_child_count: 0,
  status: "Closed",
  token_address: USDC_ID,
  total_budget_usdc: "20.00",
  funded_amount_usdc: "20.00",
  allocated_budget_usdc: "14.00",
  settled_amount_usdc: "14.00",
  refunded_amount_usdc: "6.00",
  remaining_escrow_usdc: "0.00",
  unallocated_budget_usdc: "6.00",
  explorer_url: `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`,
  source: "stellar-soroban",
};

const PARENT_ACTIVE_UNFUNDED = {
  ...PARENT_2,
  status: "Active",
  funded_amount: "0",
  funded_amount_usdc: "0.00",
  allocated_budget: "0",
  allocated_budget_usdc: "0.00",
  settled_amount: "0",
  settled_amount_usdc: "0.00",
  refunded_amount: "0",
  refunded_amount_usdc: "0.00",
  remaining_escrow: "200000000",
  remaining_escrow_usdc: "20.00",
  unallocated_budget: "200000000",
  unallocated_budget_usdc: "20.00",
  open_child_count: 0,
};

const CHILD_SETTLED = {
  id: 3,
  parent_id: 2,
  provider: PROVIDER_A,
  budget: "60000000",
  budget_usdc: "6.00",
  status: "Settled",
  evidence_hash: "5f560cf28f859dd3326c9f14d65f501a7959a34e3daaadb6bf26e69f6fafea53",
  submission_count: 1,
  rejection_reason: null,
  settled_amount: "60000000",
  settled_amount_usdc: "6.00",
  dispute_reason: null,
  dispute_resolution: null,
  dispute_resolution_label: null,
  explorer_url: `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`,
  source: "stellar-soroban",
};

const CHILD_DISPUTED = {
  id: 4,
  parent_id: 2,
  provider: PROVIDER_B,
  budget: "80000000",
  budget_usdc: "8.00",
  status: "Disputed",
  evidence_hash: "ab".repeat(32),
  submission_count: 1,
  rejection_reason: "Research deliverable requires additional source verification",
  settled_amount: "0",
  settled_amount_usdc: "0.00",
  dispute_reason: "Source verification evidence uploaded",
  dispute_resolution: null,
  dispute_resolution_label: null,
  explorer_url: `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`,
  source: "stellar-soroban",
};

const CHILD_SUBMITTED = {
  id: 6,
  parent_id: 2,
  provider: PROVIDER_A,
  budget: "20000000",
  budget_usdc: "2.00",
  status: "Submitted",
  evidence_hash: "ef".repeat(32),
  submission_count: 1,
  rejection_reason: null,
  settled_amount: "0",
  settled_amount_usdc: "0.00",
  dispute_reason: null,
  dispute_resolution: null,
  dispute_resolution_label: null,
  explorer_url: `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`,
  source: "stellar-soroban",
};

const CHILD_ACCEPTED = {
  ...CHILD_SUBMITTED,
  id: 5,
  status: "Accepted",
  provider: PROVIDER_A,
  evidence_hash: "cd".repeat(32),
};

const CHILDREN = [CHILD_SETTLED, CHILD_DISPUTED, CHILD_SUBMITTED];

const AGREEMENT_PROPOSED = {
  id: "11111111-1111-4111-8111-111111111111",
  parentOnchainId: 2,
  childOnchainId: 4,
  ownerAddress: OWNER,
  providerAddress: PROVIDER_B,
  approverAddress: APPROVER,
  status: "proposed",
  currentVersion: 2,
  activeVersion: null,
  currentAgreementHash: "d".repeat(64),
  onchainAnchorTxHash: null,
  fundedVerified: false,
  activatedAt: null,
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  versions: [
    {
      id: "v1",
      agreementId: "11111111-1111-4111-8111-111111111111",
      version: 1,
      proposedBy: OWNER,
      title: "Research Brief v1",
      description: "Initial research brief",
      deliverables: ["report.pdf"],
      acceptanceCriteria: [
        { criterionKey: "sources", title: "Sources", description: "5 primary sources", required: true },
      ],
      budgetStroops: "80000000",
      paymentAsset: USDC_ID,
      startDate: "2026-12-20T00:00:00.000Z",
      submissionDeadline: "2026-12-27T00:00:00.000Z",
      reviewPeriodHours: 120,
      revisionAllowance: 2,
      revisionWindowHours: 72,
      verificationCategory: "research_analysis",
      changeSummary: "Initial",
      agreementHash: "c".repeat(64),
      createdAt: "2026-12-20T00:00:00.000Z",
    },
    {
      id: "v2",
      agreementId: "11111111-1111-4111-8111-111111111111",
      version: 2,
      proposedBy: PROVIDER_B,
      title: "Research Brief (Amended)",
      description: "Extended deadline for source verification",
      deliverables: ["report.pdf"],
      acceptanceCriteria: [
        { criterionKey: "sources", title: "Sources", description: "5 primary sources", required: true },
      ],
      budgetStroops: "80000000",
      paymentAsset: USDC_ID,
      startDate: "2026-12-20T00:00:00.000Z",
      submissionDeadline: "2026-12-29T00:00:00.000Z",
      reviewPeriodHours: 120,
      revisionAllowance: 2,
      revisionWindowHours: 72,
      verificationCategory: "research_analysis",
      changeSummary: "Extended 48h",
      agreementHash: "d".repeat(64),
      createdAt: "2026-12-20T00:00:00.000Z",
    },
  ],
  confirmations: [
    {
      id: "conf-1",
      agreementId: "11111111-1111-4111-8111-111111111111",
      version: 2,
      partyRole: "provider",
      walletAddress: PROVIDER_B,
      action: "confirmed",
      comment: "Proposed v2",
      agreementHash: "d".repeat(64),
      createdAt: "2026-12-20T00:00:00.000Z",
    },
  ],
};

const AGREEMENT_CONFIRMED = {
  id: "22222222-2222-4222-8222-222222222222",
  parentOnchainId: 2,
  childOnchainId: 3,
  ownerAddress: OWNER,
  providerAddress: PROVIDER_A,
  approverAddress: APPROVER,
  status: "confirmed",
  currentVersion: 1,
  activeVersion: 1,
  currentAgreementHash: "e".repeat(64),
  onchainAnchorTxHash: null,
  fundedVerified: false,
  activatedAt: null,
  createdAt: "2026-12-19T00:00:00.000Z",
  updatedAt: "2026-12-19T00:00:00.000Z",
  versions: [
    {
      id: "logo-v1",
      agreementId: "22222222-2222-4222-8222-222222222222",
      version: 1,
      proposedBy: OWNER,
      title: "Logo Design",
      description: "Brand mark delivery with vector source",
      deliverables: ["logo.svg"],
      acceptanceCriteria: [
        { criterionKey: "vector", title: "Vector source", description: "Deliver editable SVG", required: true },
      ],
      budgetStroops: "60000000",
      paymentAsset: USDC_ID,
      startDate: "2026-12-19T00:00:00.000Z",
      submissionDeadline: "2026-12-26T00:00:00.000Z",
      reviewPeriodHours: 120,
      revisionAllowance: 2,
      revisionWindowHours: 72,
      verificationCategory: "design",
      changeSummary: "Initial",
      agreementHash: "e".repeat(64),
      createdAt: "2026-12-19T00:00:00.000Z",
    },
  ],
  confirmations: [
    {
      id: "logo-conf-owner",
      agreementId: "22222222-2222-4222-8222-222222222222",
      version: 1,
      partyRole: "owner",
      walletAddress: OWNER,
      action: "confirmed",
      comment: null,
      agreementHash: "e".repeat(64),
      createdAt: "2026-12-19T01:00:00.000Z",
    },
    {
      id: "logo-conf-provider",
      agreementId: "22222222-2222-4222-8222-222222222222",
      version: 1,
      partyRole: "provider",
      walletAddress: PROVIDER_A,
      action: "confirmed",
      comment: null,
      agreementHash: "e".repeat(64),
      createdAt: "2026-12-19T02:00:00.000Z",
    },
  ],
};

const AI_REPORT = {
  id: "rep-1",
  jobId: "job-1",
  agreementId: AGREEMENT_PROPOSED.id,
  childOnchainId: 4,
  submissionVersion: 1,
  category: "research_analysis",
  verdict: "APPROVED",
  confidence: 0.82,
  criteriaResults: [
    {
      criterionKey: "sources",
      title: "Sources",
      status: "MET",
      evidence: "sources.json lists five primary citations",
      notes: "Citations resolve to public filings",
    },
  ],
  supportingEvidence: ["sources.json lists five primary citations"],
  identifiedShortcomings: [],
  explanation: "All acceptance criteria appear satisfied by the submitted evidence.",
  providerName: "openai",
  modelName: "gpt-test",
  evaluatedEvidenceHash: "ab".repeat(32),
  createdAt: "2026-12-20T00:00:00.000Z",
};

const FOUNDER_REVIEW = {
  id: "rev-1",
  agreementId: AGREEMENT_PROPOSED.id,
  childOnchainId: 4,
  submissionVersion: 1,
  approverAddress: APPROVER,
  verdict: "REJECTED",
  reason: "Two of five sources were not verifiable primary records.",
  unmetCriteria: ["sources"],
  evidenceRefs: [EV_1_ID],
  isReassessment: false,
  supersedesReviewId: null,
  createdAt: "2026-12-20T01:00:00.000Z",
};

const DECISIONS = [
  {
    id: "dec-1",
    agreementId: AGREEMENT_PROPOSED.id,
    childOnchainId: 4,
    submissionVersion: 1,
    submissionStatus: "SUBMITTED",
    founderStatus: "REJECTED",
    aiStatus: "APPROVED",
    overallStatus: "DISPUTE_ESCALATION",
    disputeStatus: "OPEN",
    settlementStatus: "LOCKED",
    founderReviewId: "rev-1",
    aiReportId: "rep-1",
    rationale: "Conflicting verdicts escalated to dispute resolution.",
    decidedAt: "2026-12-20T01:05:00.000Z",
  },
  {
    id: "dec-2",
    agreementId: AGREEMENT_CONFIRMED.id,
    childOnchainId: 3,
    submissionVersion: 1,
    submissionStatus: "SUBMITTED",
    founderStatus: "APPROVED",
    aiStatus: "APPROVED",
    overallStatus: "ELIGIBLE_FOR_SETTLEMENT",
    disputeStatus: "NONE",
    settlementStatus: "ELIGIBLE",
    founderReviewId: "rev-2",
    aiReportId: "rep-2",
    rationale: "Both approvals recorded.",
    decidedAt: "2026-12-20T01:06:00.000Z",
  },
];

const ENHANCED_DISPUTE = {
  id: DISPUTE_ID,
  childOnchainId: 4,
  agreementId: AGREEMENT_PROPOSED.id,
  agreementVersion: 2,
  raisedBy: APPROVER,
  reason: "Conflicting verdicts escalated to dispute resolution.",
  triggerSource: "verdict_conflict",
  founderReviewId: "rev-1",
  aiReportId: "rep-1",
  evidenceRefs: [EV_1_ID],
  status: "open",
  outcome: null,
  resolverAddress: null,
  resolutionReason: null,
  createdAt: "2026-12-20T01:05:00.000Z",
  resolvedAt: null,
};

const DISPUTE_LIST_ITEM = {
  ...CHILD_DISPUTED,
  agreement: { id: AGREEMENT_PROPOSED.id, version: 2, agreementHash: "d".repeat(64) },
  latestFounderReview: FOUNDER_REVIEW,
  latestAiReport: AI_REPORT,
  revisionCount: 0,
  enhancedRecords: [ENHANCED_DISPUTE],
};

const TASK_OTHER = {
  id: "11111111-1111-4111-8111-111111111111",
  parentOnchainId: 2,
  founderAddress: APPROVER,
  approverAddress: APPROVER,
  title: "Market research verification report",
  description:
    "Produce a structured market research verification report with primary-source citations and reproducible evidence.",
  deliverables: ["Final report", "Source appendix"],
  acceptanceCriteria: [
    {
      criterionKey: "sources",
      title: "Primary sources cited",
      description: "Every material claim cites a verifiable primary source.",
      required: true,
      verificationHint: "Check the appendix against public filings.",
    },
  ],
  budgetStroops: "80000000",
  budgetUsdc: "8.00",
  paymentAsset: USDC_ID,
  submissionDeadline: "2027-01-15T12:00:00.000Z",
  reviewPeriodHours: 120,
  revisionAllowance: 2,
  revisionWindowHours: 72,
  verificationCategory: "research_analysis",
  status: "open",
  assignedProviderAddress: null as string | null,
  assignedChildOnchainId: null as number | null,
  createdAt: "2026-12-20T08:00:00.000Z",
  updatedAt: "2026-12-20T08:00:00.000Z",
};

const TASK_OWN = {
  ...TASK_OTHER,
  id: "22222222-2222-4222-8222-222222222222",
  founderAddress: OWNER,
  approverAddress: OWNER,
  title: "Data pipeline audit",
  description:
    "Audit the indexing pipeline and produce a remediation report covering failures and retries.",
  deliverables: ["Audit report", "Remediation checklist"],
  budgetUsdc: "12.00",
  budgetStroops: "120000000",
  verificationCategory: "software_development",
};

const TASK_APPLICATION = {
  id: "33333333-3333-4333-8333-333333333333",
  taskId: TASK_OWN.id,
  providerAddress: PROVIDER_A,
  message: "I have delivered similar data pipeline audits with reproducible evidence.",
  status: "pending",
  createdAt: "2026-12-21T09:00:00.000Z",
  updatedAt: "2026-12-21T09:00:00.000Z",
};

const TASK_APPLICATION_OTHER = {
  id: "44444444-4444-4444-8444-444444444444",
  taskId: TASK_OTHER.id,
  providerAddress: PROVIDER_A,
  message: "I have completed several market research verification engagements.",
  status: "pending",
  createdAt: "2026-12-21T10:00:00.000Z",
  updatedAt: "2026-12-21T10:00:00.000Z",
};

const EVIDENCE_RECORD = {
  id: EV_1_ID,
  child_onchain_id: 4,
  submitted_by: PROVIDER_B,
  version: 1,
  title: "Source verification appendix",
  description: "Primary source list for the market report",
  original_filename: "sources.json",
  storage_key: `${EV_1_ID}.json`,
  mime_type: "application/json",
  file_size_bytes: 2048,
  sha256_hash: "9f".repeat(32),
  onchain_recorded: false,
  onchain_tx_hash: null,
  review_status: "submitted",
  created_at: "2026-12-20T00:00:00.000Z",
  disclaimer: "A hash proves byte identity, not truth.",
};

const CHILD_EVIDENCE_4 = {
  childId: 4,
  onchainEvidenceHash: "ab".repeat(32),
  onchainStatus: "Disputed",
  submissionCount: 1,
  records: [EVIDENCE_RECORD],
  assuranceStages: [
    { stage: "evidence_submitted", completed: true },
    { stage: "hash_recorded", completed: true },
    { stage: "evidence_reviewed", completed: true },
    { stage: "work_accepted", completed: false },
    { stage: "payment_settled", completed: false },
  ],
};

const TX_HASH = "9a".repeat(32);
const TX_ITEM = {
  hash: TX_HASH,
  successful: true,
  ledger: 6334000,
  createdAt: "2026-12-20T00:00:00.000Z",
  sourceAccount: OWNER,
  feeCharged: "100",
  operationCount: 1,
  explorerUrl: `https://stellar.expert/explorer/testnet/tx/${TX_HASH}`,
};

const OVERVIEW = {
  contractId: CONTRACT_ID,
  network: "testnet",
  latestLedger: 6334000,
  parentCount: 1,
  activeParentCount: 0,
  closedParentCount: 1,
  childCount: 3,
  activeChildCount: 1,
  settledChildCount: 1,
  cancelledChildCount: 0,
  disputedChildCount: 1,
  rejectedChildCount: 0,
  totalBudgetStroops: "200000000",
  totalFundedStroops: "200000000",
  totalAllocatedStroops: "140000000",
  totalSettledStroops: "140000000",
  totalRefundedStroops: "60000000",
  totalEscrowRemainingStroops: "0",
  totalBudgetUsdc: "20.00",
  totalFundedUsdc: "20.00",
  totalAllocatedUsdc: "14.00",
  totalSettledUsdc: "14.00",
  totalRefundedUsdc: "6.00",
  totalEscrowRemainingUsdc: "0.00",
  disputesRequiringAttention: [CHILD_DISPUTED],
  recentParents: [PARENT_2],
  recentChildren: CHILDREN,
  syncedAt: "2026-12-20T00:00:00.000Z",
};

const PARTICIPANTS = [
  {
    wallet_address: OWNER,
    roles: ["owner"],
    parent_ids: [2],
    child_ids: [],
    settled_amount_stroops: "0",
    source: "stellar-soroban",
  },
  {
    wallet_address: PROVIDER_B,
    roles: ["provider"],
    parent_ids: [],
    child_ids: [4],
    settled_amount_stroops: "0",
    source: "stellar-soroban",
  },
];

const CONTRACT_META = {
  name: "AUREON Engine",
  contractId: CONTRACT_ID,
  usdcContractId: USDC_ID,
  network: "testnet",
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  explorerUrl: `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`,
  methods: [
    "create_parent",
    "create_child",
    "fund_parent",
    "submit_work",
    "accept_work",
    "reject_work",
    "raise_dispute",
    "resolve_dispute",
    "settle_child",
    "cancel_child",
    "refund_parent",
    "close_parent",
    "get_parent",
    "get_child",
  ],
};

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

interface RecordedRequest {
  method: string;
  path: string;
  query: string;
  auth: string | null;
  json: Record<string, unknown> | null;
  raw: string | null;
}

function ok(route: Route, data: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify({ success: true, data }),
  });
}

function rawJson(route: Route, payload: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(payload),
  });
}

function fail(route: Route, status: number, code: string, message: string) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify({ success: false, error: { code, message } }),
  });
}

async function installFreighterMock(
  page: Page,
  options: {
    address?: string;
    network?: string;
    rejectSign?: boolean;
    connectionDelayMs?: number;
    locked?: boolean;
  } = {},
) {
  await page.addInitScript(
    (config: {
      address: string;
      network: string;
      rejectSign: boolean;
      connectionDelayMs: number;
      locked: boolean;
    }) => {
      window.addEventListener("message", (event: MessageEvent) => {
        const data = event.data as Record<string, unknown> | null;
        if (!data || data.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const reply = (payload: Record<string, unknown>) => {
          window.postMessage(
            {
              source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
              messagedId: data.messageId,
              ...payload,
            },
            window.location.origin,
          );
        };
        const respond = () => {
          switch (data.type) {
            case "REQUEST_CONNECTION_STATUS":
              reply({ isConnected: true, publicKey: config.address });
              break;
            case "REQUEST_ALLOWED_STATUS":
              reply({ isAllowed: true });
              break;
            case "REQUEST_ACCESS":
              reply(
                config.locked
                  ? {
                      publicKey: "",
                      apiError: {
                        code: -1,
                        message: "The wallet is locked. Unlock Varial and try again.",
                      },
                    }
                  : { publicKey: config.address },
              );
              break;
            case "REQUEST_PUBLIC_KEY":
              reply({ publicKey: config.address });
              break;
            case "REQUEST_NETWORK_DETAILS":
              reply({
                networkDetails: {
                  network: config.network,
                  networkName: config.network,
                  networkUrl: "https://horizon-testnet.stellar.org",
                  networkPassphrase: "Test SDF Network ; September 2015",
                  sorobanRpcUrl: "https://soroban-testnet.stellar.org",
                },
              });
              break;
            case "SUBMIT_BLOB":
              reply(
                config.rejectSign
                  ? {
                      signedBlob: null,
                      signerAddress: "",
                      apiError: { code: 1, message: "User declined signature request" },
                    }
                  : {
                      signedBlob: "MOCK_SIGNATURE_BASE64",
                      signerAddress: config.address,
                    },
              );
              break;
            case "SUBMIT_TRANSACTION":
              reply(
                config.rejectSign
                  ? {
                      signedTransaction: "",
                      signerAddress: "",
                      apiError: { code: 1, message: "User declined transaction signature" },
                    }
                  : {
                      signedTransaction: "MOCK_SIGNED_XDR",
                      signerAddress: config.address,
                    },
              );
              break;
            default:
              reply({
                apiError: { code: -1, message: `Unsupported request ${String(data.type)}` },
              });
          }
        };

        if (data.type === "REQUEST_CONNECTION_STATUS" && config.connectionDelayMs > 0) {
          setTimeout(respond, config.connectionDelayMs);
        } else {
          respond();
        }
      });
    },
    {
      address: options.address ?? OWNER,
      network: options.network ?? "TESTNET",
      rejectSign: options.rejectSign ?? false,
      connectionDelayMs: options.connectionDelayMs ?? 0,
      locked: options.locked ?? false,
    },
  );
}

/**
 * Installs a complete mock of the AUREON Fastify API. Any unmocked endpoint
 * returns 404 so missing integration coverage is caught by tests.
 * Individual tests can override specific endpoints by registering a more
 * specific `page.route(...)` after calling this helper.
 */
async function installApiMocks(
  page: Page,
  options: {
    evidenceRecords?: typeof EVIDENCE_RECORD[];
    agentsDatabaseAvailable?: boolean;
  } = {},
) {
  const requests: RecordedRequest[] = [];
  const evidenceRecords = options.evidenceRecords ?? [EVIDENCE_RECORD];
  let sessionWallet: string | null = null;
  let mockTasks = [
    { ...TASK_OTHER, applicationCount: 1, viewerApplication: null as typeof TASK_APPLICATION | null },
    { ...TASK_OWN, applicationCount: 1, viewerApplication: null as typeof TASK_APPLICATION | null },
  ];
  let mockTaskApplications = [{ ...TASK_APPLICATION }, { ...TASK_APPLICATION_OTHER }];

  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const raw = req.postData();
    let json: Record<string, unknown> | null = null;
    if (raw && (req.headers()["content-type"] ?? "").includes("application/json")) {
      try {
        json = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        json = null;
      }
    }
    requests.push({
      method,
      path,
      query: url.search,
      auth: req.headers()["authorization"] ?? null,
      json,
      raw,
    });

    const future = new Date(Date.now() + 86_400_000).toISOString();

    /* ---------------- Auth ---------------- */
    if (path === "/api/auth/challenge" && method === "POST") {
      return ok(route, {
        walletAddress: json?.walletAddress ?? OWNER,
        nonce: "a".repeat(32),
        message: "AUREON Authentication Challenge\nNetwork: testnet",
        expiresAt: future,
        transactionXdr: "MOCK_CHALLENGE_UNSIGNED_XDR",
      });
    }
    if (path === "/api/auth/verify" && method === "POST") {
      sessionWallet =
        typeof json?.walletAddress === "string" ? json.walletAddress : OWNER;
      return ok(route, {
        token: MOCK_TOKEN,
        expiresAt: future,
        walletAddress: sessionWallet,
      });
    }
    if (path === "/api/auth/me" && method === "GET") {
      return ok(route, {
        walletAddress: sessionWallet ?? OWNER,
        network: "testnet",
        issuedAt: new Date().toISOString(),
        expiresAt: future,
      });
    }

    /* ---------------- Health & metadata ---------------- */
    if (path === "/api/health") {
      return ok(route, {
        status: "ok",
        service: "aureon-api",
        network: "testnet",
        contractId: CONTRACT_ID,
        database: { configured: false, connected: false },
        timestamp: new Date().toISOString(),
      });
    }
    if (path === "/api/stellar/health") {
      return ok(route, {
        connected: true,
        network: "testnet",
        rpcUrl: "https://soroban-testnet.stellar.org",
        contractId: CONTRACT_ID,
        latencyMs: 118,
        rpc: { status: "healthy", latestLedger: 6334000 },
      });
    }
    if (path === "/api/contract") {
      return ok(route, CONTRACT_META);
    }

    /* ---------------- Overview / parents / children ---------------- */
    if (path === "/api/overview" || path === "/api/stats") {
      return ok(route, OVERVIEW);
    }
    if (path === "/api/parents" && method === "GET") {
      return ok(route, [PARENT_2]);
    }
    if (path === "/api/parents" && method === "POST") {
      const assetCode = json?.assetCode === "XLM" ? "XLM" : "USDC";
      const assetTokenAddress =
        typeof json?.assetTokenAddress === "string"
          ? json.assetTokenAddress
          : assetCode === "XLM"
            ? XLM_ID
            : USDC_ID;
      return ok(
        route,
        PREPARED_TX("create_parent", String(json?.owner ?? OWNER), {
          assetCode,
          assetTokenAddress,
        }),
        201,
      );
    }
    if (path === "/api/parents/2" && method === "GET") {
      return ok(route, { ...PARENT_2, children: CHILDREN });
    }
    if (path === "/api/parents/2/activity" && method === "GET") {
      return ok(route, {
        parentId: 2,
        milestones: [
          { type: "parent_funded", label: "Escrow funded with 20.00 USDC", status: "confirmed" },
          { type: "parent_closed", label: "Parent #2 closed with 0.00 USDC remaining escrow", status: "closed" },
        ],
        auditEntries: [],
      });
    }
    if (path === "/api/parents/2/fund" && method === "POST") {
      const assetCode = json?.assetCode === "XLM" ? "XLM" : "USDC";
      const assetTokenAddress =
        typeof json?.tokenAddress === "string"
          ? json.tokenAddress
          : assetCode === "XLM"
            ? XLM_ID
            : USDC_ID;
      return ok(
        route,
        PREPARED_TX("fund_parent", String(json?.sourceAccount ?? OWNER), {
          assetCode,
          assetTokenAddress,
        }),
      );
    }
    if (path === "/api/parents/2/refund" && method === "POST") {
      return ok(route, PREPARED_TX("refund_parent", String(json?.sourceAccount ?? OWNER)));
    }
    if (path === "/api/parents/2/close" && method === "POST") {
      return ok(route, PREPARED_TX("close_parent", String(json?.sourceAccount ?? OWNER)));
    }
    if (path === "/api/children" && method === "GET") {
      return ok(route, CHILDREN);
    }
    if (path === "/api/children" && method === "POST") {
      return ok(route, PREPARED_TX("create_child", String(json?.sourceAccount ?? OWNER)), 201);
    }
    const childAction = path.match(/^\/api\/children\/(\d+)\/(submit|accept|reject|cancel|settle)$/);
    if (childAction && method === "POST") {
      const sourceAccount = String(json?.sourceAccount ?? OWNER);
      const operation = `${childAction[2]}_${childAction[2] === "settle" || childAction[2] === "cancel" ? "child" : "work"}`;
      const operationName =
        childAction[2] === "submit"
          ? "submit_work"
          : childAction[2] === "accept"
            ? "accept_work"
            : childAction[2] === "reject"
              ? "reject_work"
              : childAction[2] === "cancel"
                ? "cancel_child"
                : "settle_child";
      void operation;
      return ok(route, PREPARED_TX(operationName, sourceAccount));
    }

    /* ---------------- Agreements ---------------- */
    if (path === "/api/agreements" && method === "GET") {
      return ok(route, [AGREEMENT_PROPOSED, AGREEMENT_CONFIRMED]);
    }
    if (path === "/api/agreements" && method === "POST") {
      return ok(route, AGREEMENT_PROPOSED, 201);
    }
    if (path === "/api/agreements/child/4" && method === "GET") {
      return ok(route, AGREEMENT_PROPOSED);
    }
    if (path.startsWith("/api/agreements/") && method === "POST") {
      const agreementId = path.split("/")[3];
      const action = path.split("/")[4];
      const base = agreementId === AGREEMENT_CONFIRMED.id ? AGREEMENT_CONFIRMED : AGREEMENT_PROPOSED;
      if (action === "confirm") {
        return ok(route, { ...base, status: "confirmed", updatedAt: new Date().toISOString() });
      }
      if (action === "activate") {
        return ok(route, {
          ...base,
          status: "active",
          activeVersion: base.currentVersion,
          fundedVerified: true,
          activatedAt: new Date().toISOString(),
        });
      }
      if (action === "amend") {
        return ok(route, {
          ...base,
          currentVersion: base.currentVersion + 1,
          status: "amendment_proposed",
        });
      }
    }

    /* ---------------- Verification ---------------- */
    if (path === "/api/verifications/status") {
      return ok(route, {
        aiProviderConfigured: false,
        aiProvider: "none",
        aiModel: null,
        decisions: DECISIONS,
        reports: [AI_REPORT],
        reviews: [FOUNDER_REVIEW],
        revisions: [],
      });
    }
    if (path === "/api/verifications/child/4/founder-review" && method === "POST") {
      return ok(
        route,
        {
          review: {
            ...FOUNDER_REVIEW,
            id: "rev-new",
            verdict: json?.verdict ?? "APPROVED",
            reason: json?.reason ?? "",
          },
          decision: { ...DECISIONS[0], founderStatus: json?.verdict ?? "APPROVED" },
        },
        201,
      );
    }
    if (path === "/api/verifications/child/4/run-ai" && method === "POST") {
      return ok(route, {
        job: { id: "job-2", status: "completed", lastError: null },
        report: {
          ...AI_REPORT,
          id: "rep-new",
          verdict: "INCONCLUSIVE",
          confidence: 0,
          explanation: "No AI provider is configured; human review required.",
        },
        decision: {
          ...DECISIONS[0],
          overallStatus: "HUMAN_REVIEW_REQUIRED",
          aiStatus: "INCONCLUSIVE",
          rationale: "AI evaluation was inconclusive; human review required.",
        },
        deduplicated: false,
      });
    }

    /* ---------------- Deadlines ---------------- */
    if (path === "/api/deadlines" && method === "GET") {
      return ok(route, {
        serverUtcNow: "2026-12-20T00:00:00.000Z",
        events: [
          {
            id: "dl-1",
            childOnchainId: 4,
            deadlineType: "review",
            dueAt: "2026-12-19T00:00:00.000Z",
            status: "missed",
            remainingSeconds: 0,
            isOverdue: true,
            notes: "Review deadline exceeded",
          },
        ],
        timeouts: [],
      });
    }
    if (path === "/api/deadlines/sweep" && method === "POST") {
      return ok(route, { checked: 1, reminded: 0, missed: 1 });
    }

    /* ---------------- Evidence ---------------- */
    if (path === "/api/evidence" && method === "GET") {
      return ok(route, {
        records: evidenceRecords,
        allowedMimeTypes: [
          "application/pdf",
          "application/json",
          "text/plain",
          "text/csv",
          "image/png",
        ],
      });
    }
    if (path === "/api/evidence" && method === "POST") {
      return ok(
        route,
        {
          ...EVIDENCE_RECORD,
          id: "55555555-5555-4555-8555-555555555555",
          title: "sources.json",
          version: 2,
        },
        201,
      );
    }
    if (path === "/api/evidence/child/4" && method === "GET") {
      return ok(route, { ...CHILD_EVIDENCE_4, records: evidenceRecords });
    }
    if (path.endsWith("/verify") && path.startsWith("/api/evidence/") && method === "POST") {
      return ok(route, {
        evidenceId: EV_1_ID,
        recordedSha256: EVIDENCE_RECORD.sha256_hash,
        computedSha256: EVIDENCE_RECORD.sha256_hash,
        fileIntegrityValid: true,
        matchesOnchainHash: true,
        expectedOnchainHash: "ab".repeat(32),
        verifiedAt: new Date().toISOString(),
        disclaimer: "A hash proves byte identity, not truth.",
      });
    }
    if (path.endsWith("/download") && path.startsWith("/api/evidence/") && method === "GET") {
      return route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": 'attachment; filename="sources.json"',
          "X-Content-SHA256": EVIDENCE_RECORD.sha256_hash,
          "Access-Control-Expose-Headers": "Content-Disposition, X-Content-SHA256",
        },
        body: JSON.stringify({ sources: 5 }),
      });
    }

    /* ---------------- Disputes ---------------- */
    if (path === "/api/disputes" && method === "GET") {
      return ok(route, [DISPUTE_LIST_ITEM]);
    }
    if (path === "/api/disputes/enhanced" && method === "GET") {
      return ok(route, [ENHANCED_DISPUTE]);
    }
    if (path === "/api/disputes/4" && method === "GET") {
      return ok(route, {
        child: CHILD_DISPUTED,
        hasDispute: true,
        agreement: AGREEMENT_PROPOSED,
        founderReviews: [FOUNDER_REVIEW],
        aiReports: [AI_REPORT],
        revisions: [],
        enhancedRecords: [ENHANCED_DISPUTE],
        auditHistory: [
          {
            id: "aud-1",
            action: "prepare_raise_dispute",
            actor_address: PROVIDER_B,
            created_at: "2026-12-20T02:00:00.000Z",
          },
        ],
      });
    }
    if (path === "/api/disputes/4/raise" && method === "POST") {
      return ok(
        route,
        PREPARED_TX("raise_dispute", String(json?.sourceAccount ?? PROVIDER_B), {
          disputeId: DISPUTE_ID,
          disputeReason: json?.reason ?? "",
          disputeEvidenceRefs: json?.evidenceRefs ?? [],
        }),
      );
    }
    if (path === "/api/disputes/4/resolve" && method === "POST") {
      return ok(route, PREPARED_TX("resolve_dispute", String(json?.sourceAccount ?? OWNER)));
    }
    if (path === "/api/disputes/4/resolve-decision" && method === "POST") {
      return ok(route, {
        dispute: {
          ...ENHANCED_DISPUTE,
          status: "resolved",
          outcome: json?.outcome ?? "release_payment",
          resolverAddress: OWNER,
          resolutionReason: json?.reason ?? "",
          resolvedAt: new Date().toISOString(),
        },
        decision: { ...DECISIONS[0], disputeStatus: "RESOLVED" },
      });
    }

    /* ---------------- Transactions ---------------- */
    if (path === "/api/transactions" && method === "GET") {
      return ok(route, {
        source: "stellar-horizon",
        contractExplorerUrl: `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`,
        items: [TX_ITEM],
      });
    }
    if (path === "/api/transactions/submit" && method === "POST") {
      return ok(route, {
        hash: "ab".repeat(32),
        status: "SUCCESS",
        ledger: 6334555,
        createdAt: new Date().toISOString(),
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${"ab".repeat(32)}`,
      });
    }
    if (path === "/api/transactions/asset-intent" && method === "POST") {
      return ok(
        route,
        {
          assetCode: json?.assetCode ?? "USDC",
          assetTokenAddress: json?.assetTokenAddress ?? USDC_ID,
          nonce: "b".repeat(48),
          expiresAt: future,
          message: "AUREON Parent Asset Intent v1",
          challengeXdr: "MOCK_ASSET_INTENT_CHALLENGE_XDR",
        },
        201,
      );
    }
    if (path.startsWith("/api/transactions/") && method === "GET") {
      const hash = path.split("/")[3] ?? TX_HASH;
      return ok(route, {
        hash,
        status: "SUCCESS",
        ledger: 6334999,
        createdAt: "2026-12-20T03:00:00.000Z",
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${hash}`,
      });
    }
    if (path.startsWith("/api/balances/") && method === "GET") {
      const wantsXlm =
        url.searchParams.get("tokenAddress") === XLM_ID ||
        url.searchParams.get("assetCode") === "XLM";
      return ok(route, {
        tokenAddress: wantsXlm ? XLM_ID : USDC_ID,
        assetCode: wantsXlm ? "XLM" : "USDC",
        accountAddress: path.split("/")[3],
        balanceStroops: wantsXlm ? "250000000" : "150000000",
        balanceUsdc: wantsXlm ? "25.00" : "15.00",
      });
    }
    if (path.startsWith("/api/reputation/") && method === "GET") {
      return ok(route, {
        walletAddress: path.split("/")[3],
        notice: "Facts are recorded from verified workflow events.",
        verifiedOnchainSummary: {
          owned_parents: 1,
          assigned_children: 2,
          settled_usdc: "6.00",
        },
        verifiedWorkflowFacts: { deadline_met: 1 },
      });
    }

    /* ---------------- Agents ---------------- */
    if (path === "/api/agents" && method === "GET") {
      return ok(route, {
        registeredAgents: [],
        onchainParticipants: PARTICIPANTS,
        databaseAvailable: options.agentsDatabaseAvailable ?? false,
      });
    }
    if (path === "/api/agents" && method === "POST") {
      return ok(
        route,
        {
          id: "66666666-6666-4666-8666-666666666666",
          name: json?.name ?? "Agent",
          wallet_address: json?.walletAddress ?? OWNER,
          role: json?.role ?? "provider",
          status: "active",
          description: json?.description ?? null,
          endpoint_url: null,
          capabilities: json?.capabilities ?? [],
          created_at: new Date().toISOString(),
        },
        201,
      );
    }
    const agentActivity = path.match(/^\/api\/agents\/(G[A-Z2-7]{55})\/activity$/);
    if (agentActivity && method === "GET") {
      const address = agentActivity[1];
      return ok(route, {
        address,
        ownedParents: address === OWNER ? [PARENT_2] : [],
        approvedParents: [],
        assignedChildren: address === PROVIDER_B ? [CHILD_DISPUTED] : [],
      });
    }

    /* ---------------- Explore Tasks ---------------- */
    const taskViewer = req.headers()["authorization"] ? (sessionWallet ?? OWNER) : null;
    const taskSummary = (task: (typeof mockTasks)[number]) => {
      const apps = mockTaskApplications.filter((app) => app.taskId === task.id);
      return {
        ...task,
        applicationCount: apps.length,
        viewerApplication: taskViewer
          ? apps.find((app) => app.providerAddress === taskViewer) ?? null
          : null,
      };
    };
    const taskDetail = (task: (typeof mockTasks)[number]) => {
      const summary = taskSummary(task);
      const isOwner = taskViewer === task.founderAddress;
      return {
        ...summary,
        isOwner,
        canApply:
          Boolean(taskViewer) &&
          !isOwner &&
          task.status === "open" &&
          summary.viewerApplication === null,
        ...(isOwner
          ? { applications: mockTaskApplications.filter((app) => app.taskId === task.id) }
          : {}),
      };
    };
    if (path === "/api/tasks" && method === "GET") {
      return ok(
        route,
        mockTasks
          .filter((task) => task.status === "open")
          .filter((task) => !taskViewer || task.founderAddress !== taskViewer)
          .map(taskSummary),
      );
    }
    if (path === "/api/tasks/mine" && method === "GET") {
      if (!taskViewer) return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
      return ok(
        route,
        mockTasks
          .filter((task) => task.founderAddress === taskViewer)
          .map(taskDetail),
      );
    }
    if (path === "/api/tasks/applications/mine" && method === "GET") {
      if (!taskViewer) return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
      return ok(
        route,
        mockTaskApplications
          .filter((app) => app.providerAddress === taskViewer)
          .map((app) => {
            const task = mockTasks.find((item) => item.id === app.taskId);
            return task ? { ...app, task: taskSummary(task) } : null;
          })
          .filter(Boolean),
      );
    }
    if (path === "/api/tasks" && method === "POST") {
      if (!taskViewer) return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
      const created = {
        ...TASK_OTHER,
        id: crypto.randomUUID(),
        parentOnchainId: Number(json?.parentOnchainId ?? 2),
        founderAddress: taskViewer,
        approverAddress: taskViewer,
        title: String(json?.title ?? "New task"),
        description: String(json?.description ?? ""),
        deliverables: Array.isArray(json?.deliverables) ? (json.deliverables as string[]) : [],
        acceptanceCriteria: Array.isArray(json?.acceptanceCriteria)
          ? (json.acceptanceCriteria as typeof TASK_OTHER.acceptanceCriteria)
          : TASK_OTHER.acceptanceCriteria,
        budgetUsdc: String(json?.budgetUsdc ?? "1.00"),
        budgetStroops: "10000000",
        submissionDeadline: String(json?.submissionDeadline ?? TASK_OTHER.submissionDeadline),
        verificationCategory: String(json?.verificationCategory ?? "general"),
        status: "open",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        applicationCount: 0,
        viewerApplication: null,
      };
      mockTasks = [created, ...mockTasks];
      return ok(route, taskDetail(created), 201);
    }
    const taskMatch = path.match(/^\/api\/tasks\/([^/]+)$/);
    if (taskMatch && method === "GET") {
      const task = mockTasks.find((item) => item.id === taskMatch[1]);
      if (!task) return fail(route, 404, "NOT_FOUND", "Task not found.");
      return ok(route, taskDetail(task));
    }
    const taskApplyMatch = path.match(/^\/api\/tasks\/([^/]+)\/applications$/);
    if (taskApplyMatch && method === "POST") {
      if (!taskViewer) return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
      const task = mockTasks.find((item) => item.id === taskApplyMatch[1]);
      if (!task) return fail(route, 404, "NOT_FOUND", "Task not found.");
      const application = {
        id: crypto.randomUUID(),
        taskId: task.id,
        providerAddress: taskViewer,
        message: String(json?.message ?? ""),
        status: "pending",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      mockTaskApplications.push(application);
      return ok(route, application, 201);
    }
    const taskDecisionMatch = path.match(
      /^\/api\/tasks\/([^/]+)\/applications\/([^/]+)\/(accept|reject)$/,
    );
    if (taskDecisionMatch && method === "POST") {
      if (!taskViewer) return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
      const task = mockTasks.find((item) => item.id === taskDecisionMatch[1]);
      if (!task) return fail(route, 404, "NOT_FOUND", "Task not found.");
      if (task.founderAddress !== taskViewer) {
        return fail(route, 403, "FORBIDDEN", "Only the task founder may manage applications.");
      }
      const target = mockTaskApplications.find((app) => app.id === taskDecisionMatch[2]);
      if (!target) return fail(route, 404, "NOT_FOUND", "Application not found.");
      if (taskDecisionMatch[3] === "accept") {
        mockTaskApplications = mockTaskApplications.map((app) =>
          app.taskId === task.id
            ? {
                ...app,
                status: app.id === target.id ? "accepted" : app.status === "pending" ? "rejected" : app.status,
              }
            : app,
        );
        task.status = "assigned";
        task.assignedProviderAddress = target.providerAddress;
      } else {
        const appIndex = mockTaskApplications.findIndex((app) => app.id === target.id);
        if (appIndex >= 0) {
          mockTaskApplications[appIndex] = { ...mockTaskApplications[appIndex]!, status: "rejected" };
        }
      }
      return ok(route, taskDetail(task));
    }
    const taskCancelMatch = path.match(/^\/api\/tasks\/([^/]+)\/cancel$/);
    if (taskCancelMatch && method === "POST") {
      if (!taskViewer) return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
      const task = mockTasks.find((item) => item.id === taskCancelMatch[1]);
      if (!task) return fail(route, 404, "NOT_FOUND", "Task not found.");
      if (task.founderAddress !== taskViewer) {
        return fail(route, 403, "FORBIDDEN", "Only the task founder may cancel this task.");
      }
      task.status = "cancelled";
      mockTaskApplications = mockTaskApplications.map((app) =>
        app.taskId === task.id && (app.status === "pending" || app.status === "accepted")
          ? { ...app, status: "cancelled" }
          : app,
      );
      return ok(route, taskDetail(task));
    }
    const taskChildOrderMatch = path.match(/^\/api\/tasks\/([^/]+)\/child-order$/);
    if (taskChildOrderMatch && method === "POST") {
      if (!taskViewer) return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
      const task = mockTasks.find((item) => item.id === taskChildOrderMatch[1]);
      if (!task) return fail(route, 404, "NOT_FOUND", "Task not found.");
      if (task.founderAddress !== taskViewer) {
        return fail(route, 403, "FORBIDDEN", "Only the task founder may link a Child Order.");
      }
      const childOnchainId = Number(json?.childOnchainId);
      if (!Number.isSafeInteger(childOnchainId) || childOnchainId <= 0) {
        return fail(route, 400, "VALIDATION_ERROR", "Invalid Child Order ID.");
      }
      task.assignedChildOnchainId = childOnchainId;
      return ok(route, taskDetail(task));
    }

    /* ---------------- Interoperability ---------------- */
    if (path === "/api/mcp/tools" && method === "GET") {
      return ok(route, {
        protocol: "mcp",
        version: "2024-11-05",
        authorizationPolicy: "Write tools return unsigned XDR only.",
        tools: [
          {
            name: "get_order",
            description: "Read parent order state from Soroban",
            requiresWalletSignature: false,
            inputSchema: { type: "object", properties: { parent_id: { type: "number" } } },
          },
          {
            name: "check_budget",
            description: "Check remaining budget for a parent order",
            requiresWalletSignature: false,
            inputSchema: { type: "object", properties: { parent_id: { type: "number" } } },
          },
          {
            name: "prepare_create_parent",
            description: "Return unsigned XDR for a new parent order",
            requiresWalletSignature: true,
            inputSchema: { type: "object" },
          },
        ],
      });
    }
    if (path === "/api/mcp" && method === "POST") {
      return rawJson(route, {
        jsonrpc: "2.0",
        id: 1,
        result: {
          content: [{ type: "text", text: "Budget lookup complete" }],
          structuredContent: {
            parent_id: 2,
            remaining_stroops: "60000000",
            status: "active",
          },
        },
      });
    }
    if (path === "/api/a2a/tasks" && method === "GET") {
      return ok(route, {
        agentCard: { name: "AUREON", version: "1.0.0", capabilities: { tasks: true } },
        tasks: [
          {
            id: "aureon-child-4",
            parentId: "aureon-parent-2",
            status: { state: "input-required", onchainStatus: "Disputed" },
            provider: PROVIDER_B,
            budgetUsdc: "8.00",
            evidenceHash: "ab".repeat(32),
          },
        ],
      });
    }

    return fail(route, 404, "UNMOCKED_ENDPOINT", `Unmocked API request: ${method} ${path}`);
  });

  return { requests };
}

type ApiRequestLog = Awaited<ReturnType<typeof installApiMocks>>["requests"];

function findRequest(
  requests: ApiRequestLog,
  method: string,
  path: string,
): RecordedRequest | undefined {
  return requests.find((r) => r.method === method && r.path === path);
}

async function connectWallet(page: Page, walletName = "Freighter / Varial") {
  await page.getByRole("button", { name: "Connect Wallet" }).click();
  const picker = page.getByRole("dialog", { name: "Connect a Stellar wallet" });
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: `Connect with ${walletName}` }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
}

/**
 * Installs an in-browser mock for Hana Wallet or Rabet so Playwright can
 * exercise the multi-wallet kit without real extensions.
 */
async function installBrowserWalletMock(
  page: Page,
  wallet: "hana" | "rabet",
  options: { address: string; rejectSign?: boolean } = { address: OWNER },
) {
  await page.addInitScript(
    (config: { wallet: string; address: string; rejectSign: boolean }) => {
      const w = window as unknown as Record<string, unknown>;
      if (config.wallet === "hana") {
        w.hanaWallet = {
          stellar: {
            getPublicKey: async () => config.address,
            signMessage: async () => {
              if (config.rejectSign) throw new Error("User declined signature request");
              return "HANA_SIGNATURE_BASE64";
            },
            signTransaction: async () => {
              if (config.rejectSign) throw new Error("User declined transaction signature");
              return "HANA_SIGNED_XDR";
            },
          },
        };
      } else {
        w.rabet = {
          connect: async () => ({ publicKey: config.address }),
          sign: async () => {
            if (config.rejectSign) throw new Error("User declined transaction signature");
            return { xdr: "RABET_SIGNED_XDR" };
          },
        };
      }
    },
    { wallet, address: options.address, rejectSign: options.rejectSign ?? false },
  );
}

/* -------------------------------------------------------------------------- */
/* Tests                                                                       */
/* -------------------------------------------------------------------------- */

test.describe("Landing page", () => {
  test("presents the protocol, live snapshot and CTA navigation", async ({ page }) => {
    await installApiMocks(page);
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: /Programmable assurance for delegated work/i }),
    ).toBeVisible();
    await expect(page.getByText("Live protocol snapshot")).toBeVisible();
    await expect(page.getByText("Stellar Soroban · Contract V1 live on Testnet")).toBeVisible();
    await expect(page.getByText("20.00", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Dual verification").first()).toBeVisible();
    await expect(page.getByText("What is enforced on-chain — and what is not yet.")).toBeVisible();
    await expect(page.getByText("Until Contract V2 is implemented and deployed")).toBeVisible();

    await page.getByRole("link", { name: "Open Command Centre" }).first().click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Command Centre" })).toBeVisible();
  });

  test("reports the live snapshot honestly when the API is unavailable", async ({ page }) => {
    await installApiMocks(page);
    let attempts = 0;
    await page.route(
      (url) => url.pathname === "/api/stats",
      async (route) => {
        attempts += 1;
        if (attempts === 1) {
          return fail(route, 502, "RPC_DOWN", "Stellar RPC unreachable");
        }
        return ok(route, OVERVIEW);
      },
    );
    await page.goto("/");

    await expect(page.getByText("Live snapshot unavailable")).toBeVisible();
    await page.getByRole("button", { name: "Retry connection" }).click();
    await expect(page.getByText("Total funded escrow")).toBeVisible();
    await expect(page.getByText("20.00", { exact: false }).first()).toBeVisible();
  });
});

test.describe("Dashboard", () => {
  test("shows live escrow, pending reviews, deadlines and transactions", async ({ page }) => {
    await installApiMocks(page);
    await page.goto("/dashboard");

    await expect(page.getByRole("heading", { name: "Command Centre" })).toBeVisible();
    await expect(page.getByText("20.00 USDC").first()).toBeVisible();
    await expect(page.getByText("14.00 USDC").first()).toBeVisible();
    await expect(page.getByText("Orders Requiring Dispute or Review Attention")).toBeVisible();
    await expect(page.getByText("Pending reviews")).toBeVisible();
    await expect(page.getByText("Deadlines & timeouts")).toBeVisible();
    await expect(page.getByText("Child #4 · review")).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Wallet" })).toBeVisible();
  });

  test("renders an error banner with working retry", async ({ page }) => {
    await installApiMocks(page);
    let shouldFail = true;
    await page.route(
      (url) => url.pathname === "/api/overview",
      async (route) => {
        if (shouldFail) {
          return fail(route, 502, "RPC_DOWN", "Stellar RPC unreachable");
        }
        return ok(route, OVERVIEW);
      },
    );
    await page.goto("/dashboard");
    await expect(page.getByText("Stellar RPC unreachable")).toBeVisible();
    shouldFail = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("Total Funded Escrow")).toBeVisible();
  });
});

test.describe("Parent orders & wallet authentication", () => {
  test("connects wallet, authenticates, validates and creates a parent order", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.goto("/orders");

    await expect(page.getByRole("heading", { name: "Parent Orders" })).toBeVisible();
    await expect(page.getByText("#2")).toBeVisible();

    await connectWallet(page);

    await page.getByRole("button", { name: "New Parent Order" }).click();
    const dialog = page.getByRole("dialog", { name: "Create parent commercial obligation" });

    await dialog.getByLabel("Approver Stellar address (G…)").fill("not-an-address");
    await dialog.getByLabel("Total budget (USDC)").fill("20");
    await dialog.getByRole("button", { name: "Prepare Transaction" }).click();
    await expect(dialog.getByText("Enter a valid Stellar approver address")).toBeVisible();

    await dialog.getByLabel("Approver Stellar address (G…)").fill(APPROVER);
    await dialog.getByRole("button", { name: "Prepare Transaction" }).click();

    const review = page.getByRole("dialog", { name: "Create Parent Order" });
    await expect(review).toBeVisible();
    await expect(review.getByText("create_parent")).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();

    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    const challenge = findRequest(requests, "POST", "/api/auth/challenge");
    const verify = findRequest(requests, "POST", "/api/auth/verify");
    const prepare = findRequest(requests, "POST", "/api/parents");
    const submit = findRequest(requests, "POST", "/api/transactions/submit");

    expect(challenge).toBeTruthy();
    expect(verify?.json).toMatchObject({
      walletAddress: OWNER,
      signature: "MOCK_SIGNATURE_BASE64",
    });
    expect(prepare?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(prepare?.json).toMatchObject({
      owner: OWNER,
      approver: APPROVER,
      totalBudgetUsdc: "20",
    });
    expect(submit?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(submit?.json).toMatchObject({
      operation: "create_parent",
      signedXdr: "MOCK_SIGNED_XDR",
      senderAddress: OWNER,
      assetCode: "USDC",
      assetTokenAddress: USDC_ID,
      assetIntent: {
        nonce: "b".repeat(48),
        signature: "MOCK_SIGNATURE_BASE64",
      },
    });
    expect(findRequest(requests, "POST", "/api/transactions/asset-intent")?.json).toMatchObject({
      signedXdr: "MOCK_SIGNED_XDR",
      assetCode: "USDC",
      assetTokenAddress: USDC_ID,
    });
  });

  test("creates an XLM parent order through the asset selector", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.goto("/orders");
    await connectWallet(page);

    await page.getByRole("button", { name: "New Parent Order" }).click();
    const dialog = page.getByRole("dialog", { name: "Create parent commercial obligation" });
    await dialog.getByRole("radio", { name: /Native Stellar XLM/ }).click();
    await dialog.getByLabel("Approver Stellar address (G…)").fill(APPROVER);
    await dialog.getByLabel("Total budget (XLM)").fill("12.5");
    await dialog.getByRole("button", { name: "Prepare Transaction" }).click();

    const review = page.getByRole("dialog", { name: "Create Parent Order" });
    await expect(review).toBeVisible();
    await expect(review.getByText("XLM", { exact: true }).first()).toBeVisible();
    await expect(review.getByText("12.5 XLM", { exact: true })).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    const prepare = findRequest(requests, "POST", "/api/parents");
    expect(prepare?.json).toMatchObject({
      owner: OWNER,
      approver: APPROVER,
      totalBudgetUsdc: "12.5",
      assetCode: "XLM",
      assetTokenAddress: XLM_ID,
    });
    const submit = findRequest(requests, "POST", "/api/transactions/submit");
    expect(submit?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(submit?.json).toMatchObject({
      operation: "create_parent",
      assetCode: "XLM",
      assetTokenAddress: XLM_ID,
      assetIntent: {
        nonce: "b".repeat(48),
        signature: "MOCK_SIGNATURE_BASE64",
      },
    });
  });

  test("displays and funds an XLM parent order without combining assets", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    const XLM_PARENT = {
      ...PARENT_ACTIVE_UNFUNDED,
      asset_code: "XLM",
      asset_token_address: XLM_ID,
      token_address: null,
      children: [],
    };
    await page.route(
      (url) => url.pathname === "/api/parents/2",
      (route) => ok(route, XLM_PARENT),
    );
    await page.route(
      (url) => url.pathname === "/api/parents/2/activity",
      (route) =>
        ok(route, {
          parentId: 2,
          milestones: [
            {
              type: "parent_created",
              label: "Parent #2 created with 20.00 XLM budget",
              status: "recorded",
              assetCode: "XLM",
            },
          ],
          auditEntries: [],
        }),
    );
    await page.route(
      (url) => url.pathname === "/api/agreements" && url.searchParams.get("parentOnchainId") === "2",
      (route) => ok(route, []),
    );

    await page.goto("/orders/2");
    await expect(page.getByRole("heading", { name: "Parent Order #2" })).toBeVisible();
    await expect(page.getByText("20.00 XLM").first()).toBeVisible();
    await expect(page.getByText("XLM", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("USDC")).toHaveCount(0);

    await connectWallet(page);
    await page.getByRole("button", { name: /Fund Escrow \(20\.00 XLM\)/ }).click();
    const review = page.getByRole("dialog", { name: "Fund Parent #2" });
    await expect(review.getByText("Amount")).toBeVisible();
    await expect(review.getByText("20.00 XLM").first()).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    const prepare = findRequest(requests, "POST", "/api/parents/2/fund");
    expect(prepare?.json).toMatchObject({
      sourceAccount: OWNER,
      assetCode: "XLM",
      tokenAddress: XLM_ID,
    });
    const submit = findRequest(requests, "POST", "/api/transactions/submit");
    expect(submit?.json).toMatchObject({
      operation: "fund_parent",
      parentId: 2,
      assetCode: "XLM",
      assetTokenAddress: XLM_ID,
    });
  });

  test("inspects a parent order and funds escrow as owner", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/parents/2",
      (route) => ok(route, { ...PARENT_ACTIVE_UNFUNDED, children: CHILDREN }),
    );

    await page.goto("/orders");
    await page.getByRole("link", { name: /Inspect/ }).click();
    await expect(page.getByRole("heading", { name: "Parent Order #2" })).toBeVisible();
    await expect(page.getByText("Child #3", { exact: true })).toBeVisible();
    await expect(page.getByText("Escrow accounting")).toBeVisible();

    await connectWallet(page);
    await page.getByRole("button", { name: /Fund Escrow \(20.00 USDC\)/ }).click();

    const review = page.getByRole("dialog", { name: "Fund Parent #2" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    const prepare = findRequest(requests, "POST", "/api/parents/2/fund");
    expect(prepare?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(prepare?.json).toMatchObject({ sourceAccount: OWNER });
    const submit = findRequest(requests, "POST", "/api/transactions/submit");
    expect(submit?.json).toMatchObject({ operation: "fund_parent", parentId: 2 });
  });

  test("rejects invalid parent ids and supports search filters", async ({ page }) => {
    await installApiMocks(page);
    await page.goto("/orders/not-a-number");
    await expect(page.getByText("Invalid parent order ID.")).toBeVisible();

    await page.goto("/orders");
    await page.getByRole("searchbox", { name: "Search parent orders" }).fill("zzzz");
    await expect(page.getByText("No matching parent orders")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search parent orders" }).fill("2");
    await expect(page.getByText("#2")).toBeVisible();
  });
});

test.describe("Agreements", () => {
  test("shows versioned terms, mutual confirmations and gates activation", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.goto("/agreements");

    await expect(page.getByRole("heading", { name: "Agreement Engine" })).toBeVisible();
    await expect(page.getByText("Research Brief (Amended)")).toBeVisible();
    await expect(page.getByText("Versions preserved: 2").first()).toBeVisible();
    await expect(page.getByText("Owner (Pending)")).toBeVisible();
    await expect(page.getByText("Provider (Confirmed)").first()).toBeVisible();

    // Unconfirmed agreement must not offer activation
    const proposedCard = page.locator("article", { hasText: "Research Brief (Amended)" });
    await expect(
      proposedCard.getByRole("button", { name: "Verify Funding & Activate" }),
    ).toHaveCount(0);

    // Fully confirmed agreement can be activated after wallet authentication
    const confirmedCard = page.locator("article", { hasText: "Logo Design" });
    await expect(
      confirmedCard.getByRole("button", { name: "Verify Funding & Activate" }),
    ).toBeVisible();

    await connectWallet(page);
    await confirmedCard.getByRole("button", { name: "Verify Funding & Activate" }).click();

    await expect(page.getByText("Agreement activated at v1. Funding confirmed on-chain.")).toBeVisible();
    const activate = findRequest(
      requests,
      "POST",
      `/api/agreements/${AGREEMENT_CONFIRMED.id}/activate`,
    );
    expect(activate?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
  });

  test("allows a provider to confirm the latest proposed version", async ({ page }) => {
    await installFreighterMock(page, { address: PROVIDER_B });
    const { requests } = await installApiMocks(page);
    await page.goto("/agreements");

    await connectWallet(page);
    const proposedCard = page.locator("article", { hasText: "Research Brief (Amended)" });
    await proposedCard.getByRole("button", { name: "Confirm v2" }).click();

    await expect(page.getByText(/Confirmed agreement v2/)).toBeVisible();
    const confirm = findRequest(
      requests,
      "POST",
      `/api/agreements/${AGREEMENT_PROPOSED.id}/confirm`,
    );
    expect(confirm?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(confirm?.json).toMatchObject({ comment: "Confirmed mutually." });
  });

  test("expands version history and audit confirmations", async ({ page }) => {
    await installApiMocks(page);
    await page.goto("/agreements");

    const proposedCard = page.locator("article", { hasText: "Research Brief (Amended)" });
    await proposedCard.getByRole("button", { name: /Versions & audit/ }).click();
    await expect(proposedCard.getByText("Version history")).toBeVisible();
    await expect(proposedCard.getByText("v1 · Research Brief v1")).toBeVisible();
    await expect(proposedCard.getByText("Confirmation & amendment log")).toBeVisible();
    await expect(proposedCard.getByText("Proposed v2")).toBeVisible();
  });
});

test.describe("Child orders", () => {
  test("filters children and never offers settlement for settled or disputed work", async ({ page }) => {
    await installApiMocks(page);
    await page.goto("/children");

    await expect(page.getByRole("heading", { name: "Child Orders" })).toBeVisible();
    await expect(page.getByText("#3")).toBeVisible();
    await expect(page.getByText("#4")).toBeVisible();

    // No accepted child exists in the default fixture → no Settle button at all
    await expect(page.getByRole("button", { name: "Settle", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Disputed", exact: true }).click();
    await expect(page.getByText("#4")).toBeVisible();
    await expect(page.getByText("#3")).toHaveCount(0);
  });

  test("approver rejects submitted work with a required reason", async ({ page }) => {
    await installFreighterMock(page, { address: APPROVER });
    const { requests } = await installApiMocks(page);
    await page.goto("/children");

    await connectWallet(page);

    await page.getByRole("button", { name: "Submitted", exact: true }).click();
    const row = page.locator("tr", { hasText: "#6" });
    await row.getByRole("button", { name: "Manage" }).click();

    const dialog = page.getByRole("dialog", { name: "Child Order #6" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Reject Work" }).click();
    await expect(dialog.getByText("A rejection reason of at least 3 characters is required.")).toBeVisible();

    await dialog.getByLabel("Or reject with an evidence-based reason").fill("Acceptance criteria not satisfied");
    await dialog.getByRole("button", { name: "Reject Work" }).click();

    const review = page.getByRole("dialog", { name: "Reject work for Child #6" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    const prepare = findRequest(requests, "POST", "/api/children/6/reject");
    expect(prepare?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(prepare?.json).toMatchObject({
      sourceAccount: APPROVER,
      reason: "Acceptance criteria not satisfied",
    });
  });

  test("settles an accepted child order after dual-verification eligibility", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/children",
      (route) =>
        ok(route, [
          CHILD_SETTLED,
          CHILD_DISPUTED,
          CHILD_ACCEPTED,
          { ...CHILD_SUBMITTED, status: "Accepted", id: 7 },
        ]),
    );
    await page.goto("/children");
    await connectWallet(page);

    const row = page.locator("tr", { hasText: "#5" });
    await row.getByRole("button", { name: "Settle", exact: true }).click();

    const review = page.getByRole("dialog", { name: "Settle Child #5" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    expect(findRequest(requests, "POST", "/api/children/5/settle")).toBeTruthy();
    expect(findRequest(requests, "POST", "/api/transactions/submit")?.json).toMatchObject({
      operation: "settle_child",
      childId: 5,
    });
  });
});

test.describe("Verification", () => {
  test("displays dual verdict conflicts, criteria findings and runs AI honestly", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.goto("/verification");

    await expect(page.getByRole("heading", { name: "Verification Dashboard" })).toBeVisible();
    await expect(page.getByText("DISPUTE_ESCALATION")).toBeVisible();
    await expect(page.getByText("ELIGIBLE_FOR_SETTLEMENT")).toBeVisible();
    await expect(page.getByText("INCONCLUSIVE").first()).toBeVisible();
    await expect(page.getByText("Verdict conflict")).toBeVisible();
    await expect(page.getByText("AI Verification Reports (1)")).toBeVisible();
    await expect(page.getByText("Criteria-level findings")).toBeVisible();
    await expect(page.getByText("sources.json lists five primary citations").first()).toBeVisible();
    await expect(page.getByText("Append-Only Founder Review Log (1)")).toBeVisible();

    await connectWallet(page);
    await page.getByLabel("Child order", { exact: true }).selectOption("4");
    await expect(page.getByText("Original acceptance criteria (agreement v2)")).toBeVisible();

    await page.getByRole("button", { name: "Run AI Verification on Child #4" }).click();
    await expect(page.getByText(/AI verdict recorded: INCONCLUSIVE/)).toBeVisible();
    await expect(page.getByText(/Human review required/i).first()).toBeVisible();

    const runAi = findRequest(requests, "POST", "/api/verifications/child/4/run-ai");
    expect(runAi?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(runAi?.json).toMatchObject({ submissionVersion: 1 });
  });

  test("approver submits an independent founder verdict", async ({ page }) => {
    await installFreighterMock(page, { address: APPROVER });
    const { requests } = await installApiMocks(page);
    await page.goto("/verification");

    await connectWallet(page);
    await page.getByLabel("Child order", { exact: true }).selectOption("4");
    await page.getByRole("button", { name: "APPROVED", exact: true }).click();
    await page
      .getByLabel("Detailed reason (required for rejections)")
      .fill("All criteria independently verified.");

    await page.getByRole("button", { name: "Record Append-Only Verdict" }).click();
    await expect(page.getByText(/Founder verdict recorded \(APPROVED\)/)).toBeVisible();

    const review = findRequest(requests, "POST", "/api/verifications/child/4/founder-review");
    expect(review?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(review?.json).toMatchObject({
      submissionVersion: 1,
      verdict: "APPROVED",
      reason: "All criteria independently verified.",
    });
  });
});

test.describe("Founder Desk", () => {
  test("reviews evidence integrity and processes deadlines", async ({ page }) => {
    await installFreighterMock(page, { address: APPROVER });
    const { requests } = await installApiMocks(page);
    await page.goto("/founder");

    await expect(page.getByRole("heading", { name: "Founder Desk" })).toBeVisible();
    await expect(page.getByText("Overdue Reviews")).toBeVisible();
    await expect(page.getByText("Child #4 · review")).toBeVisible();
    await expect(page.getByText("Review Queue (1)")).toBeVisible();

    await connectWallet(page);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();

    await page.getByLabel("Select child order for evidence inspection").selectOption("4");
    await expect(page.getByText("Source verification appendix")).toBeVisible();
    await expect(page.getByText(/does not independently verify/i).first()).toBeVisible();

    await page.getByRole("button", { name: "Verify Hash" }).click();
    await expect(page.getByText(/Integrity valid/)).toBeVisible();

    await page.getByRole("button", { name: "Process Deadlines" }).click();
    await expect(page.getByText(/Deadline sweep complete/)).toBeVisible();
    expect(findRequest(requests, "POST", "/api/deadlines/sweep")?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
  });
});

test.describe("Provider Desk", () => {
  test("confirms agreement and raises a dispute for rejected work", async ({ page }) => {
    await installFreighterMock(page, { address: PROVIDER_B });
    const { requests } = await installApiMocks(page);
    // Represent child #4 as rejected (not yet disputed) so the provider can raise a dispute
    await page.route(
      (url) => url.pathname === "/api/children",
      (route) =>
        ok(route, [
          CHILD_SETTLED,
          {
            ...CHILD_DISPUTED,
            status: "Rejected",
            dispute_reason: null,
          },
          CHILD_SUBMITTED,
        ]),
    );
    // Provider has not yet countersigned the proposed version in this scenario
    await page.route(
      (url) => url.pathname === "/api/agreements",
      (route) =>
        ok(route, [
          {
            ...AGREEMENT_PROPOSED,
            confirmations: AGREEMENT_PROPOSED.confirmations.filter(
              (c) => c.partyRole !== "provider",
            ),
          },
        ]),
    );

    await page.goto("/provider");
    await expect(page.getByRole("heading", { name: "Provider Desk" })).toBeVisible();
    await expect(page.getByText("Pending Confirmations")).toBeVisible();
    await expect(page.getByText("Research Brief (Amended)")).toBeVisible();

    await connectWallet(page);

    // Confirm agreement
    await page.getByRole("button", { name: "Confirm v2" }).click();
    await expect(page.getByText(/Agreement confirmed at v2/)).toBeVisible();
    expect(
      findRequest(requests, "POST", `/api/agreements/${AGREEMENT_PROPOSED.id}/confirm`)?.auth,
    ).toBe(`Bearer ${MOCK_TOKEN}`);

    // Raise dispute with evidence reference
    await page.getByRole("button", { name: "Raise Dispute" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Raise dispute — Child #4" });
    await expect(dialog).toBeVisible();
    await dialog
      .getByLabel("Dispute explanation")
      .fill("The deliverable meets every acceptance criterion; please review the rejected evidence.");
    await dialog.getByText("Source verification appendix").click();
    await dialog.getByRole("button", { name: "Prepare Dispute Transaction" }).click();

    const review = page.getByRole("dialog", { name: "Raise dispute — Child #4" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    const prepare = findRequest(requests, "POST", "/api/disputes/4/raise");
    expect(prepare?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(prepare?.json).toMatchObject({
      sourceAccount: PROVIDER_B,
      evidenceRefs: [EV_1_ID],
    });

    const submit = findRequest(requests, "POST", "/api/transactions/submit");
    expect(submit?.json).toMatchObject({
      operation: "raise_dispute",
      childId: 4,
    });
    expect(submit?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
  });
});

test.describe("Dispute Centre", () => {
  test("shows dispute context and resolves on-chain after confirmation", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.goto("/disputes");

    await expect(page.getByRole("heading", { name: "Dispute Centre" })).toBeVisible();
    await expect(
      page.getByText("Research deliverable requires additional source verification"),
    ).toBeVisible();
    await expect(page.getByText("Provider dispute explanation")).toBeVisible();
    await expect(page.getByText("verdict_conflict")).toBeVisible();

    await page.getByRole("button", { name: "Inspect history" }).click();
    await expect(page.getByText("Founder review history")).toBeVisible();
    await expect(page.getByText("AI verification reports")).toBeVisible();

    await connectWallet(page);
    await page.getByRole("button", { name: "Release Payment" }).click();
    const confirm = page.getByRole("dialog", { name: "Resolve dispute — Child #4" });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByText(/release 8.00 USDC/)).toBeVisible();
    await confirm.getByRole("button", { name: "Prepare Resolution Transaction" }).click();

    const review = page.getByRole("dialog", { name: "Resolve dispute — Child #4" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText(/Dispute resolution \(ReleasePayment\) confirmed on-chain/)).toBeVisible();

    const prepare = findRequest(requests, "POST", "/api/disputes/4/resolve");
    expect(prepare?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(prepare?.json).toMatchObject({ sourceAccount: OWNER, resolution: "ReleasePayment" });
    expect(findRequest(requests, "POST", "/api/transactions/submit")?.json).toMatchObject({
      operation: "resolve_dispute",
      childId: 4,
    });
  });

  test("records an authorized workflow resolution decision", async ({ page }) => {
    await installFreighterMock(page, { address: APPROVER });
    const { requests } = await installApiMocks(page);
    await page.goto("/disputes");

    await connectWallet(page);
    await page.getByRole("button", { name: "Record decision" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Workflow decision — Child #4" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Outcome").selectOption("uphold_rejection");
    await dialog.getByLabel("Resolution reason").fill("Independent review confirms the rejection.");
    await dialog.getByRole("button", { name: "Record Decision" }).click();

    await expect(page.getByText(/Workflow dispute decision recorded/)).toBeVisible();
    const decision = findRequest(requests, "POST", "/api/disputes/4/resolve-decision");
    expect(decision?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(decision?.json).toMatchObject({
      disputeId: DISPUTE_ID,
      outcome: "uphold_rejection",
      reason: "Independent review confirms the rejection.",
    });
  });
});

test.describe("Evidence", () => {
  test("validates uploads, authenticates provider, verifies and downloads evidence", async ({ page }) => {
    await installFreighterMock(page, { address: PROVIDER_B });
    const { requests } = await installApiMocks(page);
    await page.goto("/evidence");

    await expect(page.getByRole("heading", { name: "Evidence & Verification" })).toBeVisible();
    await expect(page.getByText(/does not independently verify the truth/i)).toBeVisible();
    await expect(page.getByText("Source verification appendix")).toBeVisible();

    await connectWallet(page);

    await page.getByLabel("Child order", { exact: true }).selectOption("4");
    await page.locator("#ev-file").setInputFiles({
      name: "malware.exe",
      mimeType: "application/x-msdownload",
      buffer: Buffer.from("MZ"),
    });
    await expect(page.getByText(/is not allowed/i)).toBeVisible();

    await page.locator("#ev-file").setInputFiles({
      name: "sources.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ sources: 5 })),
    });
    await expect(page.getByLabel("Title")).toHaveValue("sources.json");
    await page.getByLabel("Description").fill("Primary source appendix");
    await page.getByRole("button", { name: "Upload & Compute SHA-256" }).click();

    await expect(page.getByText(/Evidence uploaded as v2/)).toBeVisible();

    const upload = findRequest(requests, "POST", "/api/evidence");
    expect(upload?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(upload?.raw).toContain('name="childId"');
    expect(upload?.raw).toContain("4");
    expect(upload?.raw).toContain('name="submittedBy"');
    expect(upload?.raw).toContain(PROVIDER_B);

    // Verify existing evidence
    await page.getByRole("button", { name: "Verify Hash" }).click();
    await expect(page.getByText(/File integrity verified/)).toBeVisible();

    // Download evidence with auth-aware fetch
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("sources.json");

    // Version history inspector
    await page.getByLabel("Select child order to inspect evidence").selectOption("4");
    await expect(page.getByText(/evidence submitted/i).first()).toBeVisible();
    await expect(page.getByText(/hash recorded/i).first()).toBeVisible();
  });

  test("blocks uploads from non-provider wallets", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.goto("/evidence");
    await connectWallet(page);

    await page.getByLabel("Child order", { exact: true }).selectOption("4");
    await page.locator("#ev-file").setInputFiles({
      name: "sources.json",
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    });
    await page.getByRole("button", { name: "Upload & Compute SHA-256" }).click();

    await expect(page.getByText(/is not the provider for this child/i)).toBeVisible();
    expect(findRequest(requests, "POST", "/api/evidence")).toBeUndefined();
  });
});

test.describe("Transactions", () => {
  test("lists transactions, filters, validates and tracks a transaction hash", async ({ page }) => {
    await installApiMocks(page);
    await page.goto("/transactions");

    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();
    await expect(page.getByText("9a9a9a9a…9a9a9a9a").first()).toBeVisible();

    await page.getByRole("searchbox", { name: "Search transactions" }).fill("does-not-exist");
    await expect(page.getByText("No matching transactions")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search transactions" }).fill("");

    await page.getByLabel("Transaction hash (64 hex characters)").fill("not-a-hash");
    await page.getByRole("button", { name: "Query Stellar RPC" }).click();
    await expect(page.getByText("Enter a 64-character hexadecimal Stellar transaction hash.")).toBeVisible();

    const trackedHash = "cd".repeat(32);
    await page.getByLabel("Transaction hash (64 hex characters)").fill(trackedHash);
    await page.getByRole("button", { name: "Query Stellar RPC" }).click();
    await expect(page.getByText("SUCCESS").first()).toBeVisible();
    await expect(page.getByText("6334999")).toBeVisible();
    await expect(page.getByText(/Still pending/)).toHaveCount(0);
  });

  test("reports PENDING honestly and never as success before confirmation", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/parents/2",
      (route) => ok(route, { ...PARENT_ACTIVE_UNFUNDED, open_child_count: 0, children: [] }),
    );
    const pendingHash = "ef".repeat(32);
    await page.route(
      (url) => url.pathname === "/api/transactions/submit",
      (route) =>
        ok(route, {
          hash: pendingHash,
          status: "PENDING",
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${pendingHash}`,
        }),
    );
    await page.route(
      (url) => /^\/api\/transactions\/[0-9a-f]{64}$/.test(url.pathname),
      (route) =>
        ok(route, {
          hash: pendingHash,
          status: "PENDING",
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${pendingHash}`,
        }),
    );

    await page.goto("/orders/2");
    await connectWallet(page);
    await page.getByRole("button", { name: /Fund Escrow \(20.00 USDC\)/ }).click();
    const review = page.getByRole("dialog", { name: "Fund Parent #2" });
    await review.getByRole("button", { name: "Sign with Freighter" }).click();

    await expect(page.getByText("Transaction PENDING")).toBeVisible();
    await expect(page.getByText("Transaction SUCCESS")).toHaveCount(0);
  });
});

test.describe("Agent Network", () => {
  test("discovers on-chain participants, reports offline registry and looks up activity", async ({ page }) => {
    await installApiMocks(page);
    await page.goto("/agents");

    await expect(page.getByRole("heading", { name: "Agent Network" })).toBeVisible();
    await expect(page.getByText("PostgreSQL registry is currently offline")).toBeVisible();
    await expect(page.getByRole("button", { name: "Register Agent" })).toBeDisabled();

    await page.getByRole("button", { name: "Inspect activity" }).first().click();
    await expect(page.getByText(/Owned parents \(1\)/)).toBeVisible();
    await expect(page.getByRole("link", { name: /Parent #2/ })).toBeVisible();
  });

  test("registers an agent when the PostgreSQL registry is available", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page, { agentsDatabaseAvailable: true });
    await page.goto("/agents");

    await connectWallet(page);
    await page.getByRole("button", { name: "Register Agent" }).click();
    const dialog = page.getByRole("dialog", { name: "Register agent profile" });
    await dialog.getByLabel("Agent name").fill("Research Orchestrator");
    await dialog.getByLabel("Stellar address (G…)").fill(OWNER);
    await dialog.getByLabel("Capabilities (comma separated)").fill("research, summarisation");
    await dialog.getByRole("button", { name: "Register", exact: true }).click();

    await expect(page.getByText(/Agent “Research Orchestrator” registered/)).toBeVisible();
    const register = requests.find((r) => r.method === "POST" && r.path === "/api/agents");
    expect(register?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
  });
});

test.describe("Interoperability", () => {
  test("lists MCP tools, invokes JSON-RPC tool and displays A2A tasks", async ({ page }) => {
    const { requests } = await installApiMocks(page);
    await page.goto("/interoperability");

    await expect(page.getByRole("heading", { name: "MCP & A2A Interoperability" })).toBeVisible();
    await expect(page.getByRole("button", { name: /get_order/ })).toBeVisible();
    await expect(page.getByText("Write tools return unsigned XDR only.").first()).toBeVisible();
    await expect(page.getByText("aureon-child-4")).toBeVisible();
    await expect(page.getByText("Discovered tasks (1)")).toBeVisible();

    // Default selected tool is check_budget with prefilled args
    await page.getByRole("button", { name: "Call check_budget" }).click();
    await expect(page.getByText("Live response")).toBeVisible();
    await expect(page.getByText(/remaining_stroops/)).toBeVisible();

    const mcpCall = findRequest(requests, "POST", "/api/mcp");
    expect(mcpCall?.json).toMatchObject({
      jsonrpc: "2.0",
      method: "tools/call",
      params: { name: "check_budget", arguments: { parent_id: 2 } },
    });
  });
});

test.describe("Settings & wallet states", () => {
  test("shows health diagnostics, connects wallet, authenticates and signs out", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.goto("/settings");

    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByText("Soroban Contract ID")).toBeVisible();
    await expect(page.getByText("PostgreSQL indexer")).toBeVisible();
    await expect(page.getByText(/Ledger #6,334,000/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Freighter Wallet" })).toBeVisible();

    await page.getByRole("button", { name: "Connect Freighter Wallet" }).click();
    await expect(page.getByText("15.00 USDC")).toBeVisible();
    await expect(page.getByText("25.00 XLM")).toBeVisible();
    await expect(page.getByText("Wallet reputation facts")).toBeVisible();
    await expect(page.getByText("Verified wallet")).toBeHidden();

    await page.getByRole("button", { name: "Sign Challenge to Authenticate" }).click();
    await expect(page.getByText("Session active")).toBeVisible();
    await expect(page.getByText("Verified wallet")).toBeVisible();
    const verify = findRequest(requests, "POST", "/api/auth/verify");
    expect(verify?.json).toMatchObject({ walletAddress: OWNER });

    // Session persists across reload
    await page.reload();
    await expect(page.getByText("Session active")).toBeVisible();

    // Sign out clears the stored bearer token
    await page.getByRole("button", { name: "Sign out of session" }).click();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    const storedToken = await page.evaluate(() => window.localStorage.getItem("aureon.auth.token"));
    expect(storedToken).toBeNull();

    await expect(page.getByText("Deployed contract metadata")).toBeVisible();
    await expect(page.getByText("create_parent").first()).toBeVisible();
  });

  test("warns on wallet network mismatch and disables transaction signing", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER, network: "PUBLIC" });
    await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/parents/2",
      (route) => ok(route, { ...PARENT_ACTIVE_UNFUNDED, children: CHILDREN }),
    );
    await page.goto("/settings");
    await page.getByRole("button", { name: "Connect Freighter Wallet" }).click();
    await expect(page.getByText("Wallet network mismatch")).toBeVisible();
    await expect(page.getByText(/AUREON will not switch networks for you/)).toBeVisible();

    await page.goto("/orders/2");
    await page.getByRole("button", { name: /Fund Escrow \(20.00 USDC\)/ }).click();
    const review = page.getByRole("dialog", { name: "Fund Parent #2" });
    await expect(review).toBeVisible();
    await expect(review.getByText(/Freighter \/ Varial is on PUBLIC/)).toBeVisible();
    await expect(review.getByRole("button", { name: "Sign with Freighter / Varial" })).toBeDisabled();
  });

  test("surfaces a declined wallet signature and never reports success", async ({ page }) => {
    await installFreighterMock(page, { address: PROVIDER_B, rejectSign: true });
    const { requests } = await installApiMocks(page);
    await page.goto("/agreements");

    await connectWallet(page);
    const proposedCard = page.locator("article", { hasText: "Research Brief (Amended)" });
    await proposedCard.getByRole("button", { name: "Confirm v2" }).click();

    await expect(page.getByText("User declined signature request").first()).toBeVisible();
    expect(
      findRequest(requests, "POST", `/api/agreements/${AGREEMENT_PROPOSED.id}/confirm`),
    ).toBeUndefined();
    await expect(page.getByText("Transaction SUCCESS")).toHaveCount(0);
  });
});

test.describe("Responsive behaviour", () => {
  test("supports mobile navigation", async ({ page }) => {
    await installApiMocks(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");

    await expect(page.getByRole("heading", { name: "Command Centre" })).toBeVisible();
    await page.getByRole("button", { name: "Open menu" }).click();
    const nav = page.getByRole("navigation", { name: "Main navigation" }).last();
    await expect(nav.getByRole("link", { name: "Agreements" })).toBeVisible();
    await nav.getByRole("link", { name: "Agreements" }).click();
    await expect(page).toHaveURL(/\/agreements$/);
    await expect(page.getByRole("heading", { name: "Agreement Engine" })).toBeVisible();
  });
});

test.describe("Additional execution journeys", () => {
  const CHILD_CREATED = {
    ...CHILD_SUBMITTED,
    id: 8,
    provider: PROVIDER_A,
    status: "Created",
    evidence_hash: null,
    submission_count: 0,
  };

  test("provider validates evidence hash and submits work on-chain", async ({ page }) => {
    await installFreighterMock(page, { address: PROVIDER_A });
    const { requests } = await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/children",
      (route) => ok(route, [CHILD_SETTLED, CHILD_DISPUTED, CHILD_CREATED, CHILD_SUBMITTED]),
    );

    await page.goto("/children");
    await connectWallet(page);

    await page.getByRole("button", { name: "Created", exact: true }).click();
    const row = page.locator("tr", { hasText: "#8" });
    await row.getByRole("button", { name: "Manage" }).click();

    const dialog = page.getByRole("dialog", { name: "Child Order #8" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Submit Work" }).click();
    await expect(
      dialog.getByText("Evidence hash must be a 64-character SHA-256 hex digest."),
    ).toBeVisible();

    const evidenceHash = "7a".repeat(32);
    await dialog.getByLabel("Evidence SHA-256 hash (anchor via submit_work)").fill(evidenceHash);
    await dialog.getByRole("button", { name: "Submit Work" }).click();

    const review = page.getByRole("dialog", { name: "Submit work for Child #8" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    const prepare = findRequest(requests, "POST", "/api/children/8/submit");
    expect(prepare?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(prepare?.json).toMatchObject({
      sourceAccount: PROVIDER_A,
      evidenceHash,
    });
    expect(findRequest(requests, "POST", "/api/transactions/submit")?.json).toMatchObject({
      operation: "submit_work",
      childId: 8,
    });
  });

  test("owner cancels a created child order", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/children",
      (route) => ok(route, [CHILD_SETTLED, CHILD_DISPUTED, CHILD_CREATED, CHILD_SUBMITTED]),
    );

    await page.goto("/children");
    await connectWallet(page);
    await page.getByRole("button", { name: "Created", exact: true }).click();
    await page.locator("tr", { hasText: "#8" }).getByRole("button", { name: "Manage" }).click();

    const dialog = page.getByRole("dialog", { name: "Child Order #8" });
    await dialog.getByRole("button", { name: "Cancel Child Order" }).click();

    const review = page.getByRole("dialog", { name: "Cancel Child #8" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    expect(findRequest(requests, "POST", "/api/children/8/cancel")?.auth).toBe(
      `Bearer ${MOCK_TOKEN}`,
    );
    expect(findRequest(requests, "POST", "/api/transactions/submit")?.json).toMatchObject({
      operation: "cancel_child",
      childId: 8,
    });
  });

  test("owner refunds remaining escrow and closes the parent order", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/parents/2",
      (route) => ok(route, { ...PARENT_ACTIVE_UNFUNDED, open_child_count: 0, children: [] }),
    );

    await page.goto("/orders/2");
    await connectWallet(page);

    await page.getByRole("button", { name: "Refund Remaining Escrow" }).click();
    const refundReview = page.getByRole("dialog", { name: "Refund Parent #2" });
    await expect(refundReview).toBeVisible();
    await refundReview.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    expect(findRequest(requests, "POST", "/api/parents/2/refund")?.auth).toBe(
      `Bearer ${MOCK_TOKEN}`,
    );
    expect(findRequest(requests, "POST", "/api/transactions/submit")?.json).toMatchObject({
      operation: "refund_parent",
      parentId: 2,
    });

    await page.getByRole("button", { name: "Close Parent Order" }).click();
    const closeReview = page.getByRole("dialog", { name: "Close Parent #2" });
    await expect(closeReview).toBeVisible();
    await closeReview.getByRole("button", { name: "Sign with Freighter" }).click();

    expect(findRequest(requests, "POST", "/api/parents/2/close")?.auth).toBe(
      `Bearer ${MOCK_TOKEN}`,
    );
  });

  test("owner proposes a versioned amendment", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    const { requests } = await installApiMocks(page);
    await page.goto("/agreements");
    await connectWallet(page);

    const proposedCard = page.locator("article", { hasText: "Research Brief (Amended)" });
    await proposedCard.getByRole("button", { name: "Amend" }).click();

    const dialog = page.getByRole("dialog", { name: "Propose agreement amendment" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Change summary").fill("Extend deadline by 48 hours for source verification.");
    await dialog.getByLabel("New submission deadline (days from now, optional)").fill("10");
    await dialog.getByRole("button", { name: "Propose Amendment" }).click();

    await expect(page.getByText(/Amendment proposed as v3/)).toBeVisible();
    const amend = findRequest(
      requests,
      "POST",
      `/api/agreements/${AGREEMENT_PROPOSED.id}/amend`,
    );
    expect(amend?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(amend?.json).toMatchObject({
      changeSummary: "Extend deadline by 48 hours for source verification.",
    });
    expect(typeof amend?.json?.submissionDeadline).toBe("string");
  });

  test("provider anchors an uploaded evidence hash on-chain", async ({ page }) => {
    await installFreighterMock(page, { address: PROVIDER_B });
    const { requests } = await installApiMocks(page);
    await page.goto("/evidence");
    await connectWallet(page);

    await page.getByRole("button", { name: "Anchor On-Chain" }).click();
    const review = page.getByRole("dialog", { name: "Record evidence hash — Child #4" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Sign with Freighter" }).click();
    await expect(page.getByText("Transaction SUCCESS")).toBeVisible();

    const prepare = findRequest(requests, "POST", "/api/children/4/submit");
    expect(prepare?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(prepare?.json).toMatchObject({
      sourceAccount: PROVIDER_B,
      evidenceHash: EVIDENCE_RECORD.sha256_hash,
    });
    expect(findRequest(requests, "POST", "/api/transactions/submit")?.json).toMatchObject({
      operation: "submit_work",
      childId: 4,
    });
  });
});

test.describe("Multi-wallet support", () => {
  test("lists compatible wallets in the picker and connects Freighter / Varial", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    await installApiMocks(page);
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Connect Wallet" }).click();
    const picker = page.getByRole("dialog", { name: "Connect a Stellar wallet" });
    await expect(picker).toBeVisible();
    for (const name of ["LOBSTR", "xBull", "Albedo", "Rabet", "Hana Wallet"]) {
      await expect(picker.getByText(name, { exact: true })).toBeVisible();
    }
    await expect(
      picker.getByRole("button", { name: "Connect with Freighter / Varial" }),
    ).toBeVisible();

    await picker.getByRole("button", { name: "Connect with Freighter / Varial" }).click();
    await expect(picker).toBeHidden();
    await expect(page.getByRole("button", { name: "Switch wallet" })).toContainText(
      "Freighter / Varial",
    );
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Disconnect wallet" })).toBeVisible();
  });

  test("switches wallet to Hana Wallet, clears the previous session and re-authenticates", async ({
    page,
  }) => {
    await installFreighterMock(page, { address: OWNER });
    await installBrowserWalletMock(page, "hana", { address: PROVIDER_B });
    const { requests } = await installApiMocks(page);
    await page.goto("/orders");

    await connectWallet(page);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();
    expect(
      await page.evaluate(() => window.localStorage.getItem("aureon.auth.token")),
    ).toBe(MOCK_TOKEN);

    await page.getByRole("button", { name: "Switch wallet" }).click();
    const picker = page.getByRole("dialog", { name: "Connect a Stellar wallet" });
    await expect(picker.getByRole("button", { name: "Connect with Hana Wallet" })).toBeVisible();
    await picker.getByRole("button", { name: "Connect with Hana Wallet" }).click();
    await expect(picker).toBeHidden();

    await expect(page.getByRole("button", { name: "Switch wallet" })).toContainText("Hana Wallet");
    await expect(page.getByRole("button", { name: "Switch wallet" })).toContainText("GDNPEE");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    expect(
      await page.evaluate(() => window.localStorage.getItem("aureon.auth.token")),
    ).toBeNull();

    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();
    const verifyCalls = requests.filter(
      (r) => r.method === "POST" && r.path === "/api/auth/verify",
    );
    expect(verifyCalls).toHaveLength(2);
    expect(verifyCalls[0]?.json).toMatchObject({
      walletAddress: OWNER,
      signature: "MOCK_SIGNATURE_BASE64",
    });
    expect(verifyCalls[1]?.json).toMatchObject({
      walletAddress: PROVIDER_B,
      signature: "HANA_SIGNATURE_BASE64",
    });
  });

  test("authenticates Rabet via a signed challenge transaction when message signing is unsupported", async ({
    page,
  }) => {
    await installBrowserWalletMock(page, "rabet", { address: PROVIDER_A });
    const { requests } = await installApiMocks(page);
    await page.goto("/orders");

    await connectWallet(page, "Rabet");
    await expect(page.getByRole("button", { name: "Switch wallet" })).toContainText("Rabet");

    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();

    const verify = findRequest(requests, "POST", "/api/auth/verify");
    expect(verify?.json).toMatchObject({
      walletAddress: PROVIDER_A,
      signedXdr: "RABET_SIGNED_XDR",
    });
    expect(verify?.json?.signature).toBeUndefined();
  });

  test("detects a slow Varial extension beyond the kit timeout and connects", async ({
    page,
  }) => {
    await installFreighterMock(page, { address: OWNER, connectionDelayMs: 1300 });
    await installApiMocks(page);
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Connect Wallet" }).click();
    const picker = page.getByRole("dialog", { name: "Connect a Stellar wallet" });
    const varialRow = picker.locator("li").filter({ hasText: "Freighter / Varial" });

    await expect(varialRow.getByText("Available")).toBeVisible({ timeout: 10_000 });
    await varialRow.getByRole("button", { name: "Connect with Freighter / Varial" }).click();

    await expect(picker).toBeHidden();
    await expect(page.getByRole("button", { name: "Switch wallet" })).toContainText(
      "Freighter / Varial",
    );
  });

  test("shows an installed but locked Varial as available and reports the locked state", async ({
    page,
  }) => {
    await installFreighterMock(page, { address: OWNER, locked: true });
    await installApiMocks(page);
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Connect Wallet" }).click();
    const picker = page.getByRole("dialog", { name: "Connect a Stellar wallet" });
    const varialRow = picker.locator("li").filter({ hasText: "Freighter / Varial" });

    await expect(varialRow.getByText("Available")).toBeVisible();
    await varialRow.getByRole("button", { name: "Connect with Freighter / Varial" }).click();

    await expect(picker.getByText(/Varial is locked/i)).toBeVisible();
    await expect(picker).toBeVisible();
  });

  test("shows an unavailable Varial as not detected and refreshes detection on window focus", async ({
    page,
  }) => {
    await installApiMocks(page);
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Connect Wallet" }).click();
    const picker = page.getByRole("dialog", { name: "Connect a Stellar wallet" });
    const varialRow = picker.locator("li").filter({ hasText: "Freighter / Varial" });

    await expect(varialRow.getByText("Not detected")).toBeVisible({ timeout: 10_000 });
    await expect(varialRow.getByRole("link", { name: "Install" })).toBeVisible();

    await page.evaluate((address) => {
      window.addEventListener("message", (event: MessageEvent) => {
        const data = event.data as Record<string, unknown> | null;
        if (!data || data.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        if (data.type !== "REQUEST_CONNECTION_STATUS") return;
        window.postMessage(
          {
            source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
            messagedId: data.messageId,
            isConnected: true,
            publicKey: address,
          },
          window.location.origin,
        );
      });
    }, OWNER);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));

    await expect(varialRow.getByText("Available")).toBeVisible({ timeout: 10_000 });
    await expect(
      varialRow.getByRole("button", { name: "Connect with Freighter / Varial" }),
    ).toBeVisible();
  });
});

test.describe("Dashboard Testnet funds", () => {
  test("explains XLM and USDC sources, copies addresses and handles Friendbot states", async ({
    page,
  }) => {
    await installFreighterMock(page, { address: OWNER });
    await installApiMocks(page);

    const friendbotRequests: string[] = [];
    let attempt = 0;
    await page.route(/^https:\/\/friendbot\.stellar\.org\//, async (route) => {
      friendbotRequests.push(route.request().url());
      attempt += 1;
      const cors = { "access-control-allow-origin": "*" };

      if (attempt === 1) {
        await route.fulfill({
          status: 503,
          contentType: "application/problem+json",
          headers: cors,
          body: JSON.stringify({ detail: "temporary outage" }),
        });
        return;
      }
      if (attempt === 2) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: cors,
          body: JSON.stringify({ hash: "b".repeat(64), ledger: 6334001 }),
        });
        return;
      }
      await route.fulfill({
        status: 400,
        contentType: "application/problem+json",
        headers: cors,
        body: JSON.stringify({ detail: "account already funded to starting balance" }),
      });
    });

    await page.goto("/dashboard");
    const panel = page.getByRole("region", { name: "Get Testnet Funds" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/Friendbot only distributes test XLM/i)).toBeVisible();
    await expect(panel.getByText(USDC_ID, { exact: true })).toBeVisible();
    await expect(
      panel.getByRole("link", { name: /Circle's Testnet Faucet/i }),
    ).toHaveAttribute("href", "https://faucet.circle.com/");
    await expect(panel.getByText(/GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5/)).toBeVisible();
    await expect(
      panel.getByText(/XLM is the native network asset used for transaction fees/i),
    ).toBeVisible();
    await expect(panel.getByText("No wallet connected.")).toBeVisible();
    await expect(
      panel.getByRole("link", { name: "Official Friendbot" }),
    ).toHaveAttribute("href", "https://friendbot.stellar.org/");
    await expect(
      panel.getByRole("button", { name: "Get test XLM from Friendbot" }),
    ).toBeDisabled();

    await connectWallet(page);
    await expect(panel.getByText(OWNER, { exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Copy wallet address" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Copy USDC contract address" })).toBeVisible();
    await expect(
      panel.getByRole("link", { name: "Official Friendbot" }),
    ).toHaveAttribute("href", `https://friendbot.stellar.org/?addr=${OWNER}`);

    const friendbotButton = panel.getByRole("button", {
      name: "Get test XLM from Friendbot",
    });
    await expect(friendbotButton).toBeEnabled();

    await friendbotButton.click();
    await expect(panel.getByText("Friendbot request failed")).toBeVisible();
    await expect(panel.getByText(/temporary outage/)).toBeVisible();
    await expect(panel.getByRole("link", { name: /Open Friendbot directly/ })).toBeVisible();

    await friendbotButton.click();
    await expect(
      panel.getByRole("button", { name: "Requesting test XLM…" }),
    ).toBeVisible();
    await expect(panel.getByText("Test XLM requested")).toBeVisible();
    await expect(panel.getByRole("link", { name: /View transaction/ })).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/testnet/tx/${"b".repeat(64)}`,
    );

    await friendbotButton.click();
    await expect(panel.getByText("Already funded")).toBeVisible();

    expect(friendbotRequests).toEqual([
      `https://friendbot.stellar.org/?addr=${OWNER}`,
      `https://friendbot.stellar.org/?addr=${OWNER}`,
      `https://friendbot.stellar.org/?addr=${OWNER}`,
    ]);
  });
});

test.describe("Explore Tasks", () => {
  test("loads public listings without auth and fetches parent orders only after sign-in", async ({
    page,
  }) => {
    const eligibleParent = {
      ...PARENT_ACTIVE_UNFUNDED,
      owner: OWNER,
      funded_amount: "200000000",
      funded_amount_usdc: "20.00",
      asset_code: "USDC",
      asset_token_address: USDC_ID,
      token_address: USDC_ID,
    };
    const parentRequests: Array<string | null> = [];
    await installFreighterMock(page, { address: OWNER });
    await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/parents",
      (route) => {
        const auth = route.request().headers()["authorization"] ?? null;
        parentRequests.push(auth);
        if (auth !== `Bearer ${MOCK_TOKEN}`) {
          return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
        }
        return ok(route, [eligibleParent]);
      },
    );

    await page.goto("/tasks");
    await expect(page.getByRole("heading", { name: "Explore Tasks" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Market research verification report" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Data pipeline audit" })).toBeVisible();
    await expect(page.getByText("Failed to load open tasks.")).toHaveCount(0);
    expect(parentRequests).toHaveLength(0);

    await page.getByRole("button", { name: "View details" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Market research verification report" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Parent Order #undefined")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close dialog" }).click();

    await connectWallet(page);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();
    await expect.poll(() => parentRequests.length).toBeGreaterThan(0);
    expect(parentRequests.every((auth) => auth === `Bearer ${MOCK_TOKEN}`)).toBe(true);

    await page.getByRole("button", { name: "Publish Task" }).click();
    const publishDialog = page.getByRole("dialog", { name: "Publish an open task" });
    await expect(publishDialog).toBeVisible();
    await expect(
      publishDialog.getByRole("option", { name: /Parent #2 - 20\.00 USDC available/ }),
    ).toBeAttached();
  });

  test("lists open tasks from other founders, filters, hides own tasks and opens details", async ({
    page,
  }) => {
    await installFreighterMock(page, { address: OWNER });
    await installApiMocks(page);
    await page.goto("/tasks");

    await expect(page.getByRole("heading", { name: "Explore Tasks" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Market research verification report" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Data pipeline audit" })).toBeVisible();

    await connectWallet(page);
    await expect(page.getByRole("heading", { name: "Data pipeline audit" })).toBeHidden();
    await expect(
      page.getByRole("heading", { name: "Market research verification report" }),
    ).toBeVisible();

    await page.getByLabel("Search open tasks").fill("astrophysics");
    await expect(page.getByText("No tasks match your filters")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();

    await page.getByLabel("Filter by category").selectOption("software_development");
    await expect(page.getByText("No tasks match your filters")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(
      page.getByRole("heading", { name: "Market research verification report" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "View details" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Market research verification report" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("8.00 USDC", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Primary sources cited")).toBeVisible();
    await expect(dialog.getByText("Final report")).toBeVisible();
    await expect(dialog.getByLabel("Application message")).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();

    await page.getByRole("button", { name: /My applications \(0\)/ }).click();
    await expect(page.getByText("No applications yet")).toBeVisible();
  });

  test("allows a provider to apply to an open task and tracks the application", async ({
    page,
  }) => {
    await installFreighterMock(page, { address: PROVIDER_B });
    const { requests } = await installApiMocks(page);
    await page.goto("/tasks");
    await connectWallet(page);

    const card = page.locator("article").filter({
      hasText: "Market research verification report",
    });
    await card.getByRole("button", { name: "View details" }).click();
    const dialog = page.getByRole("dialog", { name: "Market research verification report" });
    await dialog
      .getByLabel("Application message")
      .fill("I can deliver this report with verified primary sources.");
    await dialog.getByRole("button", { name: "Apply to task" }).click();

    await expect(
      page.getByText("Application submitted. You can track its status in My applications."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /My applications \(1\)/ })).toBeVisible();
    const applicationCard = page.locator("article").filter({
      hasText: "Market research verification report",
    });
    await expect(applicationCard.getByText("Pending")).toBeVisible();
    await expect(
      applicationCard.getByText("I can deliver this report with verified primary sources."),
    ).toBeVisible();

    const apply = findRequest(
      requests,
      "POST",
      "/api/tasks/11111111-1111-4111-8111-111111111111/applications",
    );
    expect(apply?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
    expect(apply?.json).toMatchObject({
      message: "I can deliver this report with verified primary sources.",
    });
  });

  test("allows a founder to review applications and accept a provider", async ({ page }) => {
    await installFreighterMock(page, { address: APPROVER });
    const { requests } = await installApiMocks(page);
    await page.goto("/tasks");
    await connectWallet(page);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();

    await expect(
      page.getByRole("heading", { name: "Market research verification report" }),
    ).toBeHidden();

    await expect(
      page.getByRole("button", { name: /My tasks \(1\)/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: /My tasks \(1\)/ }).click();
    const card = page.locator("article").filter({
      hasText: "Market research verification report",
    });
    await expect(card.getByText("APPLICATIONS (1)")).toBeVisible();
    await expect(
      card.getByText("I have completed several market research verification engagements."),
    ).toBeVisible();
    await card.getByRole("button", { name: "Accept" }).click();

    await expect(
      page.getByText(/Provider accepted in the marketplace\. This does not create an on-chain Child Order/),
    ).toBeVisible();
    await expect(card.getByText("Provider accepted", { exact: true })).toBeVisible();
    await expect(card.getByText("Marketplace acceptance only:")).toBeVisible();
    await expect(card.getByText("Listing: assigned")).toBeVisible();

    await card.getByLabel("Child Order ID").fill("77");
    await card.getByRole("button", { name: "Link Child Order" }).click();
    await expect(
      page.getByText(/Child Order #77 linked to this task/),
    ).toBeVisible();
    await expect(card.getByText(/On-chain Child Order #77 is linked/)).toBeVisible();

    const acceptCall = findRequest(
      requests,
      "POST",
      "/api/tasks/11111111-1111-4111-8111-111111111111/applications/44444444-4444-4444-8444-444444444444/accept",
    );
    expect(acceptCall?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
  });

  test("lets only the accepted provider submit a deliverable and see founder feedback", async ({
    page,
  }) => {
    const taskId = TASK_OTHER.id;
    const acceptedTask = {
      ...TASK_OTHER,
      status: "assigned" as const,
      assignedProviderAddress: PROVIDER_A,
      assignedChildOnchainId: 8,
      isOwner: false,
      canApply: false,
      viewerApplication: {
        ...TASK_APPLICATION,
        taskId,
        providerAddress: PROVIDER_A,
        status: "accepted" as const,
      },
    };
    const submission = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      child_onchain_id: 8,
      task_id: taskId,
      task_title: TASK_OTHER.title,
      submitted_by: PROVIDER_A,
      version: 1,
      title: "research-notes.json",
      description: "Research notes with primary source references.",
      evidence_links: ["https://example.org/source"],
      original_filename: "research-notes.json",
      storage_key: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json",
      mime_type: "application/json",
      file_size_bytes: 120,
      sha256_hash: "ab".repeat(32),
      onchain_recorded: false,
      onchain_tx_hash: null,
      review_status: "submitted",
      created_at: new Date().toISOString(),
      disclaimer: "A blockchain hash proves the recorded bytes, not the truth of the content.",
    };
    const deliverables = {
      taskId,
      taskTitle: TASK_OTHER.title,
      childOnchainId: 8,
      submissions: [submission],
      latestDecision: null,
      founderReviews: [
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          childOnchainId: 8,
          submissionVersion: 1,
          approverAddress: APPROVER,
          verdict: "REJECTED" as const,
          reason: "Please add one more primary source.",
          unmetCriteria: ["sources"],
          evidenceRefs: [],
          isReassessment: false,
          supersedesReviewId: null,
          createdAt: new Date().toISOString(),
        },
      ],
      aiReports: [],
      revisions: [],
      disputes: [],
    };
    const { requests } = await installApiMocks(page);
    await installFreighterMock(page, { address: PROVIDER_A });
    await page.route(
      (url) => url.pathname === `/api/tasks/${taskId}`,
      (route) => ok(route, acceptedTask),
    );
    await page.route(
      (url) => url.pathname === `/api/tasks/${taskId}/deliverables`,
      async (route) => {
        const request = route.request();
        requests.push({
          method: request.method(),
          path: new URL(request.url()).pathname,
          query: new URL(request.url()).search,
          auth: request.headers()["authorization"] ?? null,
          json: null,
          raw: request.postData(),
        });
        if (route.request().method() === "POST") {
          return ok(route, submission, 201);
        }
        return ok(route, deliverables);
      },
    );

    await page.goto("/tasks");
    await connectWallet(page);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();
    const card = page.locator("article").filter({ hasText: TASK_OTHER.title });
    await card.getByRole("button", { name: "View details" }).click();
    const dialog = page.getByRole("dialog", { name: TASK_OTHER.title });
    await expect(dialog.getByRole("button", { name: "Submit Deliverables" })).toBeVisible();
    await expect(dialog.getByText("Please add one more primary source.")).toBeVisible();
    await dialog
      .locator("#task-deliverable-description")
      .fill("Research notes with primary source references.");
    await dialog
      .getByLabel("Evidence links (one per line)")
      .fill("https://example.org/source");
    await dialog.getByRole("button", { name: "Submit Deliverables" }).click();

    await expect(dialog.getByText(/Deliverable v1 saved/)).toBeVisible();
    await expect(dialog.getByText(/^SHA-256 [0-9a-f]/i)).toBeVisible();
    const submitted = findRequest(
      requests,
      "POST",
      `/api/tasks/${taskId}/deliverables`,
    );
    expect(submitted?.auth).toBe(`Bearer ${MOCK_TOKEN}`);
  });
});

test.describe("Account privacy and wallet state", () => {
  test("clears cached parent orders when the wallet disconnects", async ({ page }) => {
    await installFreighterMock(page, { address: OWNER });
    await installApiMocks(page);
    await page.route(
      (url) => url.pathname === "/api/parents",
      (route) => {
        if (route.request().headers()["authorization"] !== `Bearer ${MOCK_TOKEN}`) {
          return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
        }
        return ok(route, [PARENT_2]);
      },
    );

    await page.goto("/orders");
    await connectWallet(page);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();
    await expect(page.getByText("#2", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Disconnect wallet" }).click();
    await expect(page.getByRole("button", { name: "Connect Wallet" })).toBeVisible();
    await expect(page.getByText("#2", { exact: true })).toHaveCount(0);
  });

  test("scopes dashboard metrics to the authenticated account across wallet switches", async ({
    page,
  }) => {
    await installFreighterMock(page, { address: OWNER });
    await installBrowserWalletMock(page, "hana", { address: PROVIDER_B });
    await installApiMocks(page);
    const future = new Date(Date.now() + 86_400_000).toISOString();

    await page.route(
      (url) => url.pathname === "/api/auth/verify",
      async (route) => {
        const body = JSON.parse(route.request().postData() ?? "{}") as {
          walletAddress?: string;
        };
        const wallet = body.walletAddress ?? OWNER;
        return ok(route, {
          token: `token-${wallet}`,
          expiresAt: future,
          walletAddress: wallet,
        });
      },
    );
    await page.route(
      (url) => url.pathname === "/api/overview",
      (route) => {
        const auth = route.request().headers()["authorization"];
        if (auth === `Bearer token-${OWNER}`) {
          return ok(route, {
            ...OVERVIEW,
            totalFundedStroops: "110000000",
            totalFundedUsdc: "11.00",
          });
        }
        if (auth === `Bearer token-${PROVIDER_B}`) {
          return ok(route, {
            ...OVERVIEW,
            parentCount: 0,
            childCount: 0,
            totalBudgetStroops: "0",
            totalFundedStroops: "0",
            totalSettledStroops: "0",
            totalRefundedStroops: "0",
            totalEscrowRemainingStroops: "0",
            totalBudgetUsdc: "0.00",
            totalFundedUsdc: "0.00",
            totalSettledUsdc: "0.00",
            totalRefundedUsdc: "0.00",
            totalEscrowRemainingUsdc: "0.00",
            disputesRequiringAttention: [],
            recentParents: [],
            recentChildren: [],
          });
        }
        return fail(route, 401, "UNAUTHORIZED", "Authentication required.");
      },
    );

    await page.goto("/dashboard");
    await expect(page.getByText("11.00 USDC")).toHaveCount(0);

    await connectWallet(page);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();
    await expect(page.getByText("11.00 USDC").first()).toBeVisible();

    await page.getByRole("button", { name: "Switch wallet" }).click();
    const picker = page.getByRole("dialog", { name: "Connect a Stellar wallet" });
    await picker.getByRole("button", { name: "Connect with Hana Wallet" }).click();
    await expect(picker).toBeHidden();
    await expect(page.getByText("Session active")).toHaveCount(0);
    await expect(page.getByText("11.00 USDC")).toHaveCount(0);

    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Session active")).toBeVisible();
    await expect(page.getByText("0.00 USDC").first()).toBeVisible();
    await expect(page.getByText("11.00 USDC")).toHaveCount(0);
  });
});
