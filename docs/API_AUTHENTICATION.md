# AUREON API Authentication

The API uses Stellar Ed25519 wallet signatures for user authentication. It never receives or stores wallet private keys.

## 1. Request a Challenge

```http
POST /api/auth/challenge
Content-Type: application/json

{"walletAddress":"G..."}
```

Example:

```bash
curl -X POST http://localhost:4000/api/auth/challenge \
  -H "Content-Type: application/json" \
  -d '{"walletAddress":"GABCDEFGHIJKLMNOPQRSTUVWXYZ..."}'
```

The response contains a nonce, challenge message, expiry and a zero-value challenge transaction for wallets that cannot sign arbitrary messages:

```json
{
  "success": true,
  "data": {
    "walletAddress": "G...",
    "nonce": "hex-nonce",
    "message": "AUREON Authentication Challenge\n...",
    "expiresAt": "2026-12-20T00:00:00.000Z",
    "transactionXdr": "AAAAAgAAA... (base64 unsigned Stellar transaction, manageData nonce + expiry memo)"
  }
}
```

## 2. Sign the Challenge

**Option A — message signing (preferred; Freighter/Varial, LOBSTR, xBull, Hana, other SEP-53 wallets):**

Sign the challenge `message` per SEP-53 (used by Freighter/Varial and other SEP-53 wallets): hash the UTF-8 bytes of `"Stellar Signed Message:\n" + message` with SHA-256, sign that 32-byte hash with Ed25519, and send the base64 signature. The API also accepts legacy raw UTF-8 and unhashed-prefixed message signatures for older wallets.

```ts
const signatureBase64 = await wallet.signMessage(challenge.message);
```

**Option B — signed challenge transaction (Albedo, Rabet, and other wallets without `signMessage`):**

Sign the exact `transactionXdr` returned by the challenge endpoint. It is a zero-value `manageData` transaction with sequence `"0"`, the nonce as value, an `AUREON authentication` memo and `maxTime` equal to the challenge expiry — it cannot move funds or be submitted. The API verifies the transaction source, operation, nonce, memo, expiry and signature.

Do not sign arbitrary transactions returned by any other source; the challenge `transactionXdr` is the only transaction that may be signed for authentication.

## 3. Exchange the Proof

```http
POST /api/auth/verify
Content-Type: application/json

{
  "walletAddress": "G...",
  "nonce": "hex-nonce",
  "signature": "base64-signature"
}
```

or, for transaction-based authentication:

```http
POST /api/auth/verify
Content-Type: application/json

{
  "walletAddress": "G...",
  "nonce": "hex-nonce",
  "signedXdr": "AAAAAgAAA... (signed challenge transaction XDR)"
}
```

Provide exactly one of `signature` or `signedXdr`. The nonce is single-use in either mode.

Successful response:

```json
{
  "success": true,
  "data": {
    "token": "encoded.payload.signature",
    "expiresAt": "2026-12-21T00:00:00.000Z",
    "walletAddress": "G..."
  }
}
```

Send the token in subsequent authenticated requests:

```http
Authorization: Bearer <token>
```

## 4. Protected Routes

Protected routes include:

- Agreement creation, confirmation and amendment.
- Founder verdict submission.
- AI verification trigger.
- Deadline sweep.
- Evidence upload and protected evidence access.
- Dispute raising and workflow resolution.
- Transaction reconciliation.
- Wallet-authenticated parent/child transaction preparation.

## 5. Error Handling

Common status codes:

- `401 UNAUTHORIZED`: missing, malformed or expired token/challenge, invalid signature, or replay.
- `403 FORBIDDEN`: authenticated wallet does not own the required role.
- `409 CONFLICT`: challenge nonce already used or state conflict.
- `400 VALIDATION_ERROR`: malformed wallet address, nonce, signature or signed challenge XDR.

## 5.1 Frontend wallet integration

The AUREON frontend uses `@creit.tech/stellar-wallets-kit` v2.8.0 with modules for Freighter/Varial, LOBSTR, xBull, Albedo, Rabet, Hana Wallet, Bitget Wallet, OneKey, Klever, Cactus Link and Scopuly. Freighter/Varial, LOBSTR, xBull and Hana use message signing; Albedo and Rabet automatically fall back to signing the challenge transaction. Switching wallets clears the previous session token in `localStorage` (`aureon.auth.token`, `aureon.auth.expiresAt`) and requires authentication for the new address.

## 6. Replay Protection

Challenge nonce reuse is prevented:

- PostgreSQL marks `used_at` atomically.
- The local memory fallback is used only when PostgreSQL is not configured.
- Production requires PostgreSQL and Redis.

## 7. Session Limitation

The current bearer token is a signed HMAC session token. It is not a Stellar transaction signature.

Production requires `EVIDENCE_REQUIRE_AUTH=true`. Evidence metadata and file reads then require a bearer token and participant authorization; the global evidence listing also requires a `childId` filter.

Production requires a strong `AUTH_TOKEN_SECRET` of at least 32 characters.
