# AUREON — Supabase PostgreSQL & Storage Setup

This guide moves AUREON's PostgreSQL database and evidence files from local Docker to Supabase so production needs no Docker and no local machine.

## 0. Current provisioning status

A dedicated Supabase project already exists and is configured for AUREON:

| Item | Value |
|---|---|
| Project name | `AUREON` |
| Project ref | `monjbojzsetyhpveahsq` |
| Region | `eu-west-3` |
| Status | `ACTIVE_HEALTHY` |
| API URL | `https://monjbojzsetyhpveahsq.supabase.co` |
| Database host | `db.monjbojzsetyhpveahsq.supabase.co` (PostgreSQL 17.12) |
| Migrations | `001_initial_schema`, `002_agreements_verification_deadlines`, `003_transaction_reconciliation`, `004_rate_limit_buckets` applied; the four version rows are present in `public.schema_migrations` |
| Tables | 32 public tables total (31 application tables plus `schema_migrations`) |
| Evidence bucket | `aureon-evidence` — private (`public = false`), 4 MiB file limit, MIME allow-list matching the API (`pdf`, `json`, `plain`, `csv`, `markdown`, `png`, `jpeg`, `webp`, `zip`) |

Still required from the project owner (these values are secrets and are deliberately not retrievable by tools):

1. **Database password** (or the full Supabase **transaction pooler** `DATABASE_URL`, port `6543`) — set it on the Vercel API project.
2. **Storage S3 access key ID + secret** (Supabase Dashboard → Project Settings → Storage → S3 access keys) — set `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` on the Vercel API project.
3. **Upstash Redis `rediss://` URL (optional, preferred)** for distributed rate limiting. If omitted, production uses the shared PostgreSQL `rate_limit_buckets` table (migration `004`) with fail-closed behavior (see `docs/VERCEL_DEPLOYMENT.md` §2.2).
4. **Vercel access token / login** to create and deploy the two Vercel projects (`apps/api`, `apps/web`).

The local Docker PostgreSQL database was not modified or reset; existing local rows were left in place. Copying local rows into Supabase is optional (see §2, "Migrating existing local data").

## 1. Create the Supabase project

1. Sign in at <https://supabase.com/dashboard> and create a project (choose a region close to the Vercel functions).
2. Save the **database password** you set during creation.
3. In **Project Settings → Database**, copy:
   - **Transaction pooler** connection string (host `aws-0-<region>.pooler.supabase.com`, port `6543`, user `postgres.<project-ref>`). Use this for the Vercel API (`DATABASE_URL`) because serverless functions open many short-lived connections and must not exhaust the direct database limit.
   - **Session pooler / direct** URI (port `5432`) if you need to run long migrations manually (optional; the transaction pooler works for the migrations too).
   - The **SSL certificate** (`prod-ca-2021.crt`) from **Database → SSL Configuration**.

Example connection strings:

```dotenv
# Transaction pooler (serverless API)
# Query params such as ?sslmode=require in DATABASE_URL are ignored in favor of
# the explicit TLS configuration below so the CA is always applied.
DATABASE_URL=postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:6543/postgres
DATABASE_SSL=true
DATABASE_SSL_REJECT_UNAUTHORIZED=true
# Required for Supabase's private root CA (prod-ca-2021.crt). Paste the PEM as
# multiline text or as a single line with literal \n escapes. Surrounding quotes
# are optional and CRLF/BOM are normalized.
DATABASE_CA_CERT="-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
DATABASE_POOL_MAX=5
```

`apps/api/src/config/env.ts` normalizes and validates `DATABASE_CA_CERT` as X.509 PEM, and rejects a CA with `DATABASE_SSL=false` or `DATABASE_SSL_REJECT_UNAUTHORIZED=false`. `apps/api/src/db/pool.ts` builds the single `pg` pool TLS configuration (`rejectUnauthorized` + `ca`) used by every PostgreSQL query, including the production rate limiter's `rate_limit_buckets` store, repositories, transactions and migrations.

## 2. Apply the existing migrations (safe, non-destructive)

> Production status for project `monjbojzsetyhpveahsq` (verified December 29, 2026): migrations `001`–`008` have been applied and recorded. Migration 007/008 expected columns were verified; RLS was enabled on all checked public tables, and broad grants to `PUBLIC`, `anon`, and `authenticated` were revoked. The production API subsequently reported `database.connected: true`. This verification does not claim that unchecked tables or policies were audited.

Migrations `001`–`004` below describe the original database setup. The current repository contains migrations `001`–`008`:

- `apps/api/src/db/migrations/001_initial_schema.sql`
- `apps/api/src/db/migrations/002_agreements_verification_deadlines.sql`
- `apps/api/src/db/migrations/003_transaction_reconciliation.sql`
- `apps/api/src/db/migrations/004_rate_limit_buckets.sql`
- `apps/api/src/db/migrations/005_open_tasks.sql`
- `apps/api/src/db/migrations/006_multi_asset_orders.sql`
- `apps/api/src/db/migrations/007_task_deliverables.sql`
- `apps/api/src/db/migrations/008_lock_down_data_api.sql`

Migration history is tracked in `schema_migrations`. The production migrations are already applied; do not rerun them there. To set up another project, review the migration files and use the migration runner so all pending migrations are applied in order.

For another Supabase project, run the migration runner from a machine that has that project's connection string in its environment:

```bash
DATABASE_URL="postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:6543/postgres" \
DATABASE_SSL=true \
npm --prefix apps/api run db:migrate

DATABASE_URL="..." DATABASE_SSL=true npm --prefix apps/api run db:status
```

For a fresh project, `db:status` should show migrations `001_initial_schema` through `008_lock_down_data_api` as applied after running `db:migrate`.

Alternative: apply all eight `.sql` files in order in the Supabase SQL editor and then insert the version rows into `schema_migrations`:

```sql
INSERT INTO schema_migrations (version)
VALUES
  ('001_initial_schema'),
  ('002_agreements_verification_deadlines'),
  ('003_transaction_reconciliation'),
  ('004_rate_limit_buckets'),
  ('005_open_tasks'),
  ('006_multi_asset_orders'),
  ('007_task_deliverables'),
  ('008_lock_down_data_api')
ON CONFLICT (version) DO NOTHING;
```

> Do not edit the migration files; they are shared with local development and existing databases. Do not run `db:rollback` against production.

### Migrating existing local data (optional)

If you want to copy existing local rows (local Docker PostgreSQL) into Supabase:

1. Create the schema in Supabase as above (empty tables).
2. Use `pg_dump --data-only --column-inserts` against the local database and apply the dump to Supabase, or copy rows table by table with a small Node script using both connection strings.
3. On-chain state (parents, children, balances) remains authoritative in Soroban and is re-indexed on reads, so only off-chain data (agreements, reviews, disputes, evidence metadata, audit events, transaction index, agents) genuinely needs migration.
4. Never copy local `wallet_challenges` or any credentials; they are short-lived/secret-free.

## 3. Configure Supabase Storage for evidence

> Status for project `monjbojzsetyhpveahsq`: the private bucket **`aureon-evidence`** (4 MiB limit, MIME allow-list) is already created. Only the S3 access key ID/secret still need to be generated and given to the Vercel API project as `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`.

Evidence files must live in object storage on Vercel (the function filesystem is ephemeral). Supabase Storage exposes an S3-compatible endpoint:

1. In Supabase **Storage**, create a **private** bucket named `aureon-evidence`.
2. In **Project Settings → Storage**, generate **S3 access keys** (Access key ID + Secret access key).
3. Copy the S3 endpoint: `https://<project-ref>.supabase.co/storage/v1/s3` (`https://monjbojzsetyhpveahsq.supabase.co/storage/v1/s3` for the provisioned project).
4. Set these API environment variables (Vercel project #2):

```dotenv
EVIDENCE_STORAGE_BACKEND=s3
EVIDENCE_REQUIRE_AUTH=true
EVIDENCE_MAX_FILE_BYTES=4194304   # keep below Vercel's ~4.5 MB function body limit
S3_ENDPOINT=https://<project-ref>.supabase.co/storage/v1/s3
S3_REGION=us-east-1               # Supabase Storage S3 region
S3_BUCKET=aureon-evidence
S3_ACCESS_KEY_ID=<s3-access-key-id>
S3_SECRET_ACCESS_KEY=<s3-secret>
S3_FORCE_PATH_STYLE=true
```

The API signs GET/PUT/DELETE requests with AWS SigV4 and preserves the `/storage/v1/s3` endpoint prefix (`buildS3ObjectUrl` in `apps/api/src/services/evidenceStorage.ts`). Uploads are written server-side by the API using these credentials; the bucket can stay private.

## 4. Remaining production services

| Need | Service | Variable |
|---|---|---|
| Distributed rate limiting (preferred) | Upstash Redis (TLS) | `REDIS_URL=rediss://default:<password>@<host>:6379` |
| Distributed rate limiting (fallback) | Supabase PostgreSQL `rate_limit_buckets` | Leave `REDIS_URL` unset; enabled automatically in production |
| Scheduled deadline sweeps | Vercel Cron or external scheduler | `CRON_SECRET` + `GET /api/cron/deadlines` (see `docs/VERCEL_DEPLOYMENT.md` §2.3) |
| AI verification (optional) | OpenAI (default `gpt-6-luna`, strict JSON Schema structured outputs), Anthropic, Gemini or custom | `AI_VERIFICATION_PROVIDER`, `AI_VERIFICATION_API_KEY`, optional `AI_VERIFICATION_MODEL`/`AI_VERIFICATION_BASE_URL` |

With these configured, **Docker is only required for local development** (`docker compose up -d postgres redis`).

## 5. Security notes

- Never commit `.env` or the Supabase service role key; the API only needs the PostgreSQL URI and Storage S3 keys.
- Keep `EVIDENCE_REQUIRE_AUTH=true` in production; protected evidence routes then require a bearer token and participant authorization.
- Use a dedicated Supabase database password and rotate it if it ever appears in logs.
- The V1 contract address and deployment are unchanged by this setup.
