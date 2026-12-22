# AUREON Frontend (Next.js 16)

The AUREON web application is the operational frontend for programmable work assurance on Stellar Soroban. It connects to the Fastify API in [`apps/api`](../api) and signs transactions with a Stellar wallet.

### Supported wallets

Multi-wallet integration uses [`@creit.tech/stellar-wallets-kit`](https://github.com/Creit-Tech/Stellar-Wallets-Kit) v2.8.0 with modules for **Freighter / Varial**, **LOBSTR**, **xBull**, **Albedo**, **Rabet**, **Hana Wallet**, **Bitget Wallet**, **OneKey**, **Klever**, **Cactus Link** and **Scopuly**.

- `Connect Wallet` opens the wallet picker; the header `Switch wallet` button and the Settings page list all supported wallets again.
- Switching or disconnecting clears the previous API session token and requires re-authentication for the newly connected address.
- Wallets with message signing (Freighter/Varial, LOBSTR, xBull, Hana) authenticate with SEP-53 message signatures; wallets without it (Albedo, Rabet) automatically sign the zero-value challenge transaction (`transactionXdr`) returned by `/api/auth/challenge` instead.
- All signing happens in the wallet extension/web app; no seed phrase or private key ever reaches AUREON.

## Routes

| Route | Purpose |
|---|---|
| `/` | Public landing page: positioning, protocol workflow, verification matrix, enforcement boundary, live Soroban snapshot |
| `/dashboard` | Command Centre: escrow accounting, review queue, deadlines, transactions, recent orders |
| `/orders` | Parent orders: filter, search, create new parent order (unsigned XDR flow) |
| `/orders/[id]` | Parent detail: escrow chart, owner controls (fund / delegate child / refund / close), children, linked agreements, milestones |
| `/children` | Child orders: status filters, role-aware manage modal (submit / accept / reject / cancel), settlement guard |
| `/agreements` | Versioned agreements: mutual confirmations, criteria, hashes, amendments, funding activation |
| `/verification` | Dual-verification matrix: founder verdicts, AI reports with criteria findings, conflict detection |
| `/founder` | Founder Desk: review queue, evidence inspector (verify/download), deadlines sweep, pending agreements |
| `/provider` | Provider Desk: agreement confirmations, assignments, payment tracking, raise dispute |
| `/disputes` | Dispute Centre: on-chain disputes, workflow escalations, resolve / record decision |
| `/evidence` | Evidence: validated upload with progress, SHA-256 verification, auth-aware download, on-chain anchoring, per-child version history |
| `/transactions` | Transactions: list, filter, track by hash, explorer links |
| `/agents` | Agent Network: on-chain participants, registry, activity lookup |
| `/interoperability` | MCP tools console and A2A agent card / tasks |
| `/settings` | Wallet, session, infrastructure health, reputation facts, contract metadata |

## Commands

Run from `apps/web`:

```bash
npm run dev        # local development server (http://localhost:3000)
npm run build      # production build
npm run lint       # ESLint
npm test           # unit tests (formatting helpers + multi-wallet kit helpers)
npm run test:e2e   # Playwright E2E (starts production server on an isolated port)
```

## Environment

Copy `.env.example` to `.env.local`:

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | Fastify API base URL including `/api` (default `http://localhost:4000/api`) |
| `NEXT_PUBLIC_STELLAR_NETWORK` | `testnet` (used for network comparison and display) |
| `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` | Passphrase passed to wallet message/transaction signing and the kit network |
| `NEXT_PUBLIC_STELLAR_CONTRACT_ID` | Preserved Contract V1 address |
| `NEXT_PUBLIC_STELLAR_USDC_CONTRACT_ID` | USDC asset contract address |
| `NEXT_PUBLIC_STELLAR_EXPLORER_URL` | Stellar Expert explorer base |

No secrets belong in `NEXT_PUBLIC_*` variables.

## Architecture notes

- `src/app/(marketing)` is the public landing route group; `src/app/(app)` is the authenticated workspace wrapped by `AppShell`.
- `src/lib/api.ts` is the single typed API client. It attaches the bearer token automatically, raises structured `ApiError`s, exposes multipart upload with progress, auth-aware downloads and status tracking.
- `src/lib/walletKit.ts` lazily loads the Stellar Wallets Kit modules in the browser, exposes the supported wallet list, connect/sign/disconnect helpers and SEP-53/unsupported-signMessage detection. `src/components/WalletModal.tsx` renders the wallet picker.
- `src/components/WalletProvider.tsx` manages wallet selection and switching, network detection, Ed25519 challenge authentication (`/api/auth/challenge` → message signature or signed challenge transaction → `/api/auth/verify`), localStorage session persistence/expiry, 401 session clearing, transaction review/signing/submission and pending transaction tracking.
- Transaction preparation endpoints require a wallet-authenticated session (`ensureAuth()`); prepared XDR is shown in a review modal, signed by the connected wallet and submitted to `/api/transactions/submit`. A transaction is only reported successful when Stellar RPC confirms `SUCCESS`.
- The UI never fabricates approvals: AI `INCONCLUSIVE` is labelled as human-review-required and never converted into approval.
- Contract V1 limitations are disclosed on the landing page, dispute centre, dashboard and evidence views. Backend agreement/dual-verification gates are labelled as coordination-layer safeguards.

## Testing

Playwright tests intercept the Fastify API, mock Freighter's `postMessage` protocol for the Varial module, and mock `window.hanaWallet` / `window.rabet` for multi-wallet switching and challenge-transaction authentication. They cover all routes and journeys without spending Testnet funds or requiring real extensions. See [`e2e/aureon.spec.ts`](e2e/aureon.spec.ts).

## Deployment

See [`../../docs/VERCEL_DEPLOYMENT.md`](../../docs/VERCEL_DEPLOYMENT.md) for exact Vercel settings for both the frontend and backend projects, environment variables, CORS requirements, Supabase and Upstash setup.
