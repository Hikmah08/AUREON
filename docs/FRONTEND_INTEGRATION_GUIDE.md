# AUREON Frontend Integration Guide

## Base Configuration

```ts
const API_BASE = "http://localhost:4000";
```

Use `/api` prefixes for every route.

## Authentication Flow

1. Request `/api/auth/challenge`.
2. Ask Freighter or another Stellar wallet to sign the challenge message.
3. Call `/api/auth/verify`.
4. Store the bearer token in application state or secure storage.
5. Send `Authorization: Bearer <token>` on protected routes.
6. Refresh/re-authenticate after token expiry.

Do not send private keys or seed phrases.

## Transaction Flow

1. Call the relevant transaction-preparation endpoint.
2. Display the returned XDR review.
3. Sign only with the required Stellar role.
4. Submit to `/api/transactions/submit`.
5. Display pending status until Stellar returns success or failure.
6. Refresh transaction status using `/api/transactions/:txHash`.
7. Optionally call `/api/transactions/reconcile` for authenticated reconciliation.

State mapping:

| Status | UI |
|---|---|
| Prepared | Unsigned XDR ready for wallet review |
| PENDING | Awaiting ledger confirmation |
| SUCCESS | Confirmed on Stellar |
| FAILED | Contract/transaction failed |
| ERROR | Submission or RPC error |

## Parent and Child Workflow

1. Create and fund a parent.
2. Create child assignments.
3. Create and confirm an agreement.
4. Verify funding and activate.
5. Provider submits evidence.
6. Submit work on-chain.
7. Founder submits an independent review.
8. Trigger AI verification.
9. Compare both verdicts.
10. Prepare settlement only when eligible.
11. Reconcile signed transaction status.

## Agreement UI

Show:

- Current and active versions.
- Owner and provider confirmation.
- Agreement hash.
- Funding state.
- Amendment history.
- Previous versions.

Do not permit activation until both parties confirm and funding is verified.

## Verification UI

The UI must distinguish:

- `APPROVED`
- `REJECTED`
- `INCONCLUSIVE`
- `AWAITING_VERIFICATION`
- `ELIGIBLE_FOR_SETTLEMENT`
- `DISPUTE_ESCALATION`
- `HUMAN_REVIEW_REQUIRED`

An inconclusive AI result is not approval.

## Evidence UI

Upload evidence with:

- child ID
- submitted wallet
- title
- optional description
- agreement version
- file

Show the SHA-256 value and the trust disclaimer.

The hash proves byte identity; it does not prove real-world truth.

## Dispute UI

Raise disputes from provider actions only.

Show:

- dispute state
- raised reason
- evidence
- deadline
- resolver
- resolution outcome

Do not represent a workflow dispute as on-chain success until transaction status is `SUCCESS`.

## Error Handling

Every API error uses:

```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "..."
  }
}
```

Frontend behavior:

- `401`: clear session and start challenge flow.
- `403`: show role/permission mismatch.
- `409`: refresh on-chain state.
- `5xx`: retry with exponential backoff.

## Known Contract V1 Limitation

The frontend must label backend dual verification and agreement enforcement as coordination-layer safeguards.

It must not claim that V1 cryptographically prevents direct settlement bypass.

Contract V2 design documents describe the planned on-chain solution but V2 is not implemented.
