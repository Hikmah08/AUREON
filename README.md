# AUREON — Programmable Work Assurance on Stellar

Organizations and founders cannot reliably delegate work and know whether agreed deliverables have been completed and fairly approved before payment. AUREON addresses this by helping organizations and founders coordinate providers and agents through scoped assignments, versioned agreements, recorded evidence, separate founder and AI evaluations, dispute workflows, and escrow activity, with Stellar Soroban providing the on-chain order and payment primitives.

- **Public source:** [github.com/Hikmah08/AUREON](https://github.com/Hikmah08/AUREON)
- **Live application:** [useaureon.vercel.app](https://useaureon.vercel.app) — verified HTTP 200 and the expected AUREON page title; this confirms the landing page is reachable, not that every workflow has been independently tested.
- **Live API:** [aureon-api-jet.vercel.app](https://aureon-api-jet.vercel.app)
- **API health:** [aureon-api-jet.vercel.app/api/health](https://aureon-api-jet.vercel.app/api/health)

## What AUREON does

Owners can define a parent work order and budget, create provider-specific child assignments, and record versioned terms and acceptance criteria. Providers can apply to public marketplace tasks, submit files or evidence links, and preserve submission history. The workflow records founder and AI evaluations, revisions, deadlines, disputes, and payment outcomes. Connected Stellar wallets authenticate users and sign transactions; AUREON's backend does not hold users' private keys.

The codebase includes multi-asset workflow support for **USDC** and **XLM**. The API and database preserve the selected asset and route relayed transactions to the configured token contract. The deployed V1 contract itself does not bind the asset choice into a Parent Order at creation; see the limitations below.

## Stellar and Soroban architecture

| Layer | Role |
|---|---|
| Soroban Contract V1 | On-chain parent and child order state, role-authorized operations, token escrow, work status, and settlement/refund primitives. |
| Fastify API (`apps/api`) | TypeScript API integrating Stellar RPC, wallet challenge authentication, PostgreSQL workflow records, evidence storage, agreement and verification coordination, deadlines, disputes, MCP JSON-RPC, A2A Agent Card, and OpenAPI docs at `/docs`. |
| Next.js app (`apps/web`) | Wallet-connected interface for orders, marketplace tasks, agreements, evidence, verification, disputes, transactions, and operational dashboards. Transactions are signed in the user's wallet. |
| PostgreSQL | Workflow and indexing persistence. Required for persistent API workflows; migrations are in `apps/api/src/db/migrations`. |

### Testnet references

- **Deployed Contract V1:** [`CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`](https://stellar.expert/explorer/testnet/contract/CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH)
- **USDC token contract:** `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- **Native XLM Stellar Asset Contract (SAC):** `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- Network: Stellar Testnet (`Test SDF Network ; September 2015`)

Judges can open the Contract V1 link in Stellar Expert to inspect the deployed contract and its Testnet activity. The optional `npm --prefix apps/api run test:live` command performs read-only checks against configured Testnet RPC and known existing test records; it submits no transactions and depends on that test state remaining available.

### Verified Stellar Testnet Activity

Deployed Contract V1: [`CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`](https://stellar.expert/explorer/testnet/contract/CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH). The following representative transactions are successful Stellar Testnet records:

- Parent Order creation: [create_parent — 2026-12-28](https://stellar.expert/explorer/testnet/tx/aead8ab6a7bfa355f65f9f513d1de2fd7e207ef61b2491f8516035a4fe6a711d)
- Parent funding: [fund_parent — 2026-12-28](https://stellar.expert/explorer/testnet/tx/4dd3e32962584dbeda11227441846c743ee94dbfd425cc520e69cf8abf637902)
- Child Order creation: [create_child — 2026-12-28](https://stellar.expert/explorer/testnet/tx/3b8daff2987448165266be4ca7c5fe4588644d8f0683b546d2a26edf99e7bd05)
- Work acceptance: [accept_work — 2026-12-15](https://stellar.expert/explorer/testnet/tx/0f559d2f8a72fff8e40e2bc9205a59cb500b799a48a7b9119a95c23da6e577bc)
- Dispute resolution: [resolve_dispute — 2026-12-15](https://stellar.expert/explorer/testnet/tx/8112b3cf94555a9af227ec4d42db65093b6049daea4d8387f5ef22394c146017)
- Settlement: [settle_child — 2026-12-15](https://stellar.expert/explorer/testnet/tx/e0d0394f56398b3c52146a8074cc1e807f0a7b4a1a564ec51f8e7324711b25ef)

The 31 indexed records were checked against Testnet Horizon; 30 contract calls were decoded and matched to this deployed contract. These successful transactions demonstrate on-chain activity, not that every UI workflow has been tested or that dual founder-and-AI verification is enforced on-chain. The full inventory is in [docs/TESTNET_TRANSACTION_EVIDENCE.md](docs/TESTNET_TRANSACTION_EVIDENCE.md). No Mainnet deployment, production-value settlement, or trustless AI verification is claimed.

## Implemented, prototype, and limitations

**Implemented in the application:** wallet challenge authentication; owner-scoped Parent/Child Orders; XLM/USDC metadata and API-side token validation; agreements with versions and hashes; marketplace applications and provider deliverable submissions; evidence files/links with hashes and version history; founder and configurable AI evaluations; decision coordination, dispute records, deadlines, and wallet-signed transaction relay; MCP and A2A integrations.

AI evaluation requires configuring a supported provider and its server-side credentials. The example configuration uses `AI_VERIFICATION_PROVIDER=none`; without an evaluator, AI results are inconclusive rather than approvals.

**V2 cryptographic attestation:** `contracts/v2_crypto_prototype` contains an experimental attestation/quorum implementation and tests. It is not deployed and is not integrated into Contract V1 settlement.

**Important security and deployment limitations — read before using funds:**

1. Deployed V1 does **not** enforce the founder-plus-AI verification gate on-chain. The API applies workflow checks when preparing relayed settlement, but after an authorized approver accepts work, a direct caller can invoke V1 `settle_child` without those API checks. V1 also does not enforce the API's independent dispute-resolver policy on-chain.
2. V1 does not cryptographically bind a Parent Order's selected asset at creation. Asset selection and token-address checks are application/API controls, not an on-chain asset allowlist.
3. The security audit identifies a refunded-parent pooled-escrow risk in the deployed V1: after a parent is refunded, its still-active state may allow new work to be created and settled against the contract's pooled token balance. The current local contract source has guards for this path, but those changes are **not** in the existing deployment.

Treat the existing contract and app as a **Testnet prototype**, not production custody or a production-ready settlement system. Do not rely on API-only safeguards as trustless on-chain guarantees. Review [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md), [`docs/FINAL_SUBMISSION_READINESS.md`](docs/FINAL_SUBMISSION_READINESS.md), and [`docs/CONTRACT_V2_RECOMMENDATION.md`](docs/CONTRACT_V2_RECOMMENDATION.md) for the full trust-boundary and deployment findings. No migration or contract deployment is performed by these instructions.

## How to Run Locally

### Prerequisites

- Node.js **22.12 or newer** and npm.
- Docker Desktop or Docker Engine for the included local PostgreSQL 16 and Redis services.
- Rust **1.84 or newer** for the Soroban host tests; the `wasm32v1-none` target is needed only for WASM contract builds.

### Install and configure

Run from the repository root:

```powershell
Copy-Item apps\api\.env.example apps\api\.env
Copy-Item apps\web\.env.example apps\web\.env.local
npm --prefix apps/api ci
npm --prefix apps/web ci
```

The checked-in examples set Testnet endpoints and contract IDs. These are the principal local settings; values below are examples, not production credentials:

| File | Variable | Safe local example |
|---|---|---|
| `apps/api/.env` | `NODE_ENV` | `development` |
| `apps/api/.env` | `PORT` | `4000` |
| `apps/api/.env` | `STELLAR_NETWORK` | `testnet` |
| `apps/api/.env` | `DATABASE_URL` | `postgresql://aureon:aureon_dev_password@localhost:5432/aureon` |
| `apps/api/.env` | `AUTH_TOKEN_SECRET` | `replace-with-a-local-random-secret-of-at-least-32-chars` |
| `apps/api/.env` | `EVIDENCE_STORAGE_BACKEND` | `local` |
| `apps/api/.env` | `AI_VERIFICATION_PROVIDER` | `none` |
| `apps/web/.env.local` | `NEXT_PUBLIC_API_URL` | `http://localhost:4000/api` |

The complete supported variable lists and local Testnet values are in [`apps/api/.env.example`](apps/api/.env.example) and [`apps/web/.env.example`](apps/web/.env.example). Never put private keys, API keys, or production secrets in `NEXT_PUBLIC_*` variables or commit local `.env` files.

### Start local services and prepare the local database

```powershell
docker compose up -d postgres redis
npm --prefix apps/api run db:migrate
```

`db:migrate` applies pending migrations to the database selected by `DATABASE_URL`. Keep it pointed at the disposable local database shown above; do not point this local setup command at production or shared data.

### Start the API and frontend

Open two terminals at the repository root:

```powershell
# Terminal 1
npm --prefix apps/api run dev
```

```powershell
# Terminal 2
npm --prefix apps/web run dev
```

- Web app: <http://localhost:3000>
- API health: <http://localhost:4000/api/health>
- API OpenAPI UI: <http://localhost:4000/docs>

Connect a Testnet wallet in the web app to authenticate and sign wallet transactions. Local transaction submission can still interact with the public Testnet; do not approve transactions unless you intend to submit them.

## Tests and verification commands

Run from the repository root:

```powershell
npm --prefix apps/api run lint
npm --prefix apps/api test
npm --prefix apps/api run build
npm --prefix apps/web run lint
npm --prefix apps/web test
npm --prefix apps/web run build
npm --prefix apps/web run test:e2e
cargo test
cargo test -p v2_crypto_prototype
```

Playwright tests use mocked API and wallet interactions; they do not require Testnet funds. The optional live API check is read-only:

```powershell
npm --prefix apps/api run test:live
```

## Further documentation

- [Product requirements](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Decisions](docs/DECISIONS.md)
- [Security audit](docs/SECURITY_AUDIT.md) · [Final submission readiness](docs/FINAL_SUBMISSION_READINESS.md) · [Contract V2 recommendation](docs/CONTRACT_V2_RECOMMENDATION.md)
- [API reference](docs/API_REFERENCE.md) · [API authentication](docs/API_AUTHENTICATION.md) · [Frontend integration](docs/FRONTEND_INTEGRATION_GUIDE.md)
- [Local backend setup](docs/LOCAL_BACKEND_SETUP.md) · [Vercel deployment](docs/VERCEL_DEPLOYMENT.md) · [Supabase setup](docs/SUPABASE_SETUP.md)
