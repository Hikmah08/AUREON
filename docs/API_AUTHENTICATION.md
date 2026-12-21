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

The response contains a nonce, challenge message and expiry:

```json
{
  "success": true,
  "data": {
    "walletAddress": "G...",
    "nonce": "hex-nonce",
    "message": "AUREON Authentication Challenge\n...",
    "expiresAt": "2026-12-20T00:00:00.000Z"
  }
}
```

## 2. Sign the Challenge

Sign the UTF-8 `message` bytes with the wallet private key.

The API accepts the signature as base64.

Example wallet integration:

```ts
const signatureBase64 = await wallet.signMessage(challenge.message);
```

Do not sign a transaction unless the API explicitly returns unsigned Soroban XDR.

## 3. Exchange the Signature

```http
POST /api/auth/verify
Content-Type: application/json

{
  "walletAddress": "G...",
  "nonce": "hex-nonce",
  "signature": "base64-signature"
}
```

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

- `401 UNAUTHORIZED`: missing, malformed or expired token/challenge.
- `403 FORBIDDEN`: authenticated wallet does not own the required role.
- `409 CONFLICT`: challenge nonce already used or state conflict.
- `400 VALIDATION_ERROR`: malformed wallet address, nonce or signature.

## 6. Replay Protection

Challenge nonce reuse is prevented:

- PostgreSQL marks `used_at` atomically.
- The local memory fallback is used only when PostgreSQL is not configured.
- Production requires PostgreSQL and Redis.

## 7. Session Limitation

The current bearer token is a signed HMAC session token. It is not a Stellar transaction signature.

Production requires `EVIDENCE_REQUIRE_AUTH=true`. Evidence metadata and file reads then require a bearer token and participant authorization; the global evidence listing also requires a `childId` filter.

Production requires a strong `AUTH_TOKEN_SECRET` of at least 32 characters.
