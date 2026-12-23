# AUREON API Reference

**Base URL:** `http://localhost:4000`
**API prefix:** `/api`
**Authentication:** Bearer token for protected routes

Most JSON API routes use:

```json
{
  "success": true,
  "data": {},
  "meta": {}
}
```

Health routes are readiness checks: when PostgreSQL is configured but unreachable, `/health` and `/api/health` return HTTP `503` and report `degraded`. If PostgreSQL is not configured in local development, the API reports `local-store` persistence and remains healthy.
`/health` returns a direct health document, and evidence downloads return file bytes rather than the JSON envelope.

Errors use:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request rejected.",
    "details": []
  }
}
```

## Health and Metadata

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/health` | None | Readiness status (503 if configured PostgreSQL is unavailable) |
| GET | `/api/health` | None | API/database readiness summary (`503` when configured PostgreSQL is unavailable) |
| GET | `/api/stellar/health` | None | Stellar RPC health |
| GET | `/api/contract` | None | Deployed V1 contract metadata |
| GET | `/docs` | None | OpenAPI Swagger UI |

## Authentication

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| POST | `/api/auth/challenge` | None | Request wallet nonce |
| POST | `/api/auth/verify` | None | Verify signature and issue bearer token |
| GET | `/api/auth/me` | Bearer | Return wallet session |

Example challenge:

```bash
curl -X POST http://localhost:4000/api/auth/challenge \
  -H "Content-Type: application/json" \
  -d '{"walletAddress":"G..."}'
```

`POST /api/auth/challenge` returns `walletAddress`, `nonce`, `message`, `expiresAt` and `transactionXdr` (a zero-value challenge transaction for wallets that cannot sign messages). `POST /api/auth/verify` accepts `{ walletAddress, nonce, signature }` (SEP-53 hashed message signature, with legacy raw/prefixed compatibility) **or** `{ walletAddress, nonce, signedXdr }` (the signed challenge transaction). Nonces are single-use and expire after 5 minutes.

## Overview and Parent Orders

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/overview` | None | Aggregated on-chain metrics |
| GET | `/api/parents` | None | List parent orders |
| POST | `/api/parents` | Bearer + owner wallet | Prepare create-parent XDR |
| GET | `/api/parents/:parentId` | None | Read parent |
| GET | `/api/parents/:parentId/activity` | None | Parent milestones/audit |
| POST | `/api/parents/:parentId/fund` | Bearer + owner wallet | Prepare fund XDR |
| POST | `/api/parents/:parentId/refund` | Bearer + owner wallet | Prepare refund XDR |
| POST | `/api/parents/:parentId/close` | Bearer + owner wallet | Prepare close XDR |

Create parent request:

```json
{
  "owner": "G...",
  "approver": "G...",
  "totalBudgetUsdc": "20.00"
}
```

The API returns an unsigned XDR and signing metadata.

## Child Orders

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/children` | None | List children |
| POST | `/api/children` | Bearer + owner wallet | Prepare create-child XDR |
| GET | `/api/children/:childId` | None | Read child |
| POST | `/api/children/:childId/submit` | Bearer + provider wallet | Prepare submit-work XDR |
| POST | `/api/children/:childId/accept` | Bearer + approver wallet | Prepare accept-work XDR |
| POST | `/api/children/:childId/reject` | Bearer + approver wallet | Prepare reject-work XDR |
| POST | `/api/children/:childId/cancel` | Bearer + owner wallet | Prepare cancel XDR |
| POST | `/api/children/:childId/settle` | None | Prepare settlement XDR |

Submit-work request:

```json
{
  "sourceAccount": "G...",
  "evidenceHash": "64-character-sha256"
}
```

Settlement remains subject to V1 contract state. The backend dual-verification gate is coordination-layer protection, not a complete on-chain guarantee.

## Agreements

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/agreements` | None | List agreements |
| GET | `/api/agreements/child/:childId` | None | Agreement for child |
| GET | `/api/agreements/:id` | None | Agreement, versions and audit |
| POST | `/api/agreements` | Bearer + owner wallet | Create proposal |
| POST | `/api/agreements/:id/confirm` | Bearer + owner/provider wallet | Confirm version |
| POST | `/api/agreements/:id/amend` | Bearer + owner/provider wallet | Propose amendment |
| POST | `/api/agreements/:id/activate` | Bearer + owner/provider wallet | Verify funding and activate |

Create-agreement request:

```json
{
  "parentOnchainId": 2,
  "childOnchainId": 3,
  "ownerAddress": "G...",
  "providerAddress": "G...",
  "approverAddress": "G...",
  "title": "Research Brief",
  "description": "Complete the research deliverable.",
  "deliverables": ["Written report"],
  "acceptanceCriteria": [
    {
      "criterionKey": "sources",
      "title": "Source verification",
      "description": "All sources are verifiable.",
      "required": true
    }
  ],
  "budgetUsdc": "6.00",
  "submissionDeadline": "2026-12-31T00:00:00.000Z"
}
```

## Verification

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/verifications/status` | None | Verification decision matrix |
| GET | `/api/verifications/child/:childId` | None | Child verification history |
| POST | `/api/verifications/child/:childId/founder-review` | Bearer + configured approver | Submit founder verdict |
| POST | `/api/verifications/child/:childId/run-ai` | Bearer | Trigger AI evaluation |

Founder review:

```json
{
  "submissionVersion": 1,
  "verdict": "APPROVED",
  "reason": "The acceptance criteria are satisfied.",
  "evidenceRefs": ["evidence-id"]
}
```

AI request:

```json
{
  "submissionVersion": 1
}
```

AI not configured returns a valid `INCONCLUSIVE` report. It does not fabricate approval.

## Evidence

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/evidence` | Conditional; child participant when protected | List evidence metadata |
| GET | `/api/evidence/child/:childId` | Conditional; child participant when protected | Evidence stages for child |
| POST | `/api/evidence` | Bearer + assigned child provider wallet | Multipart evidence upload |
| GET | `/api/evidence/:id` | Conditional; record participant when protected | Evidence metadata |
| GET | `/api/evidence/:id/download` | Conditional; record participant when protected | Download evidence |
| POST | `/api/evidence/:id/verify` | Conditional; record participant when protected | Verify SHA-256 |

Production requires `EVIDENCE_REQUIRE_AUTH=true`. Protected list requests require `childId`; metadata and file access are limited to the submitter or the child order's owner, approver, or provider.

Multipart fields:

- `childId`
- `submittedBy`
- `title`
- `description`
- `agreementVersion`
- `file`

```bash
curl -X POST http://localhost:4000/api/evidence \
  -H "Authorization: Bearer $TOKEN" \
  -F "childId=3" \
  -F "submittedBy=G..." \
  -F "title=Research report" \
  -F "file=@report.pdf"
```

## Disputes

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/disputes` | None | On-chain disputes |
| GET | `/api/disputes/enhanced` | None | Workflow disputes |
| GET | `/api/disputes/:childId` | None | Dispute details |
| POST | `/api/disputes/:childId/raise` | Bearer + provider wallet | Prepare raise-dispute XDR |
| POST | `/api/disputes/:childId/resolve` | Bearer + authorized resolution source | Prepare resolve XDR |
| POST | `/api/disputes/:childId/resolve-decision` | Bearer + resolver allowlist | Record workflow resolution |

Raise dispute:

```json
{
  "sourceAccount": "G...",
  "reason": "The rejection omitted required evidence."
}
```

Workflow resolution:

```json
{
  "disputeId": "uuid",
  "outcome": "release_payment",
  "reason": "Independent evidence is sufficient."
}
```

## Deadlines

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/deadlines` | None | List deadline events |
| POST | `/api/deadlines/sweep` | Bearer | Trigger idempotent deadline sweep |
| GET | `/api/cron/deadlines` | `Authorization: Bearer $CRON_SECRET` | Serverless scheduler endpoint for the idempotent deadline sweep (used on Vercel instead of the interval timer) |

## Reputation

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/reputation/:address` | None | Factual reputation facts |

## Transactions

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/transactions` | None | Indexed transactions or Horizon fallback |
| POST | `/api/transactions/submit` | Bearer not required | Submit wallet-signed XDR |
| POST | `/api/transactions/reconcile` | Bearer + configured reconciler wallet | Reconcile pending Stellar transactions |

`TRANSACTION_RECONCILER_ADDRESSES` is a comma-separated operator wallet allowlist. An authenticated wallet outside this list receives `403 FORBIDDEN`; leave the list empty to disable manual reconciliation.

Production on Vercel requires `EVIDENCE_STORAGE_BACKEND=s3` (Supabase Storage, Cloudflare R2 or AWS S3) and a scheduler calling `GET /api/cron/deadlines` with the `CRON_SECRET` bearer token. See `docs/VERCEL_DEPLOYMENT.md` and `docs/SUPABASE_SETUP.md`.

| GET | `/api/transactions/:txHash` | None | Transaction status |
| GET | `/api/transactions/account/:address` | None | Account Horizon history |
| GET | `/api/balances/:address` | None | USDC balance |
| GET | `/api/explorer/tx/:txHash` | None | Explorer link |

Submit:

```json
{
  "signedXdr": "base64-or-network-XDR",
  "operation": "raise_dispute",
  "childId": 4,
  "senderAddress": "G...",
  "waitForConfirmation": true,
  "disputeId": "uuid",
  "disputeReason": "The rejection is contested.",
  "disputeEvidenceRefs": []
}
```

Status values:

- `PENDING`: submitted but not confirmed.
- `SUCCESS`: confirmed by Stellar.
- `FAILED`: transaction rejected or contract invocation failed.
- `ERROR`: submission or RPC error.

Never interpret `PENDING` or signed-XDR preparation as success.

## Agents and Interoperability

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/api/agents` | None | List agents |
| POST | `/api/agents` | Bearer | Register agent |
| GET | `/api/agents/:id` | None | Agent details |
| PATCH | `/api/agents/:id` | Bearer | Update agent |
| POST | `/api/agents/:id/assign` | Bearer | Assign agent |
| GET | `/api/agents/:address/activity` | None | Agent activity |
| GET | `/api/mcp/tools` | None | MCP tool catalog |
| POST | `/api/mcp` | Conditional | MCP JSON-RPC |
| GET | `/api/a2a/tasks` | None | A2A tasks/card |
| GET | `/api/.well-known/agent.json` | None | A2A agent card |
