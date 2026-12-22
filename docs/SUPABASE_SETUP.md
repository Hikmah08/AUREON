# AUREON — Supabase PostgreSQL & Storage Setup

This guide moves AUREON's PostgreSQL database and evidence files from local Docker to Supabase so production needs no Docker and no local machine.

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
DATABASE_URL=postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:6543/postgres
DATABASE_SSL=true
DATABASE_SSL_REJECT_UNAUTHORIZED=true
# Optional but recommended: paste the PEM certificate (literal \n escapes allowed)
DATABASE_CA_CERT="-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
DATABASE_POOL_MAX=5
```

`apps/api/src/config/env.ts` validates these values, and `apps/api/src/db/pool.ts` builds the `pg` TLS configuration (`rejectUnauthorized` + optional `ca`).

## 2. Apply the existing migrations (safe, non-destructive)

The repository contains three additive migrations:

- `apps/api/src/db/migrations/001_initial_schema.sql`
- `apps/api/src/db/migrations/002_agreements_verification_deadlines.sql`
- `apps/api/src/db/migrations/003_transaction_reconciliation.sql`

They only create tables, indexes and constraints (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE … ADD COLUMN IF NOT EXISTS`). They do not drop or reset data. Migration history is tracked in `schema_migrations`.

Apply them against Supabase from a machine that has the connection string in its environment:

```bash
DATABASE_URL="postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:6543/postgres" \
DATABASE_SSL=true \
npm --prefix apps/api run db:migrate

DATABASE_URL="..." DATABASE_SSL=true npm --prefix apps/api run db:status
```

Expected output: `[APPLIED] 001_initial_schema`, `[APPLIED] 002_agreements_verification_deadlines`, `[APPLIED] 003_transaction_reconciliation`.

Alternative: paste the three `.sql` files (in order) into the Supabase SQL editor and then insert the version rows into `schema_migrations`:

```sql
INSERT INTO schema_migrations (version)
VALUES ('001_initial_schema'), ('002_agreements_verification_deadlines'), ('003_transaction_reconciliation')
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

Evidence files must live in object storage on Vercel (the function filesystem is ephemeral). Supabase Storage exposes an S3-compatible endpoint:

1. In Supabase **Storage**, create a **private** bucket named `aureon-evidence`.
2. In **Project Settings → Storage**, generate **S3 access keys** (Access key ID + Secret access key).
3. Copy the S3 endpoint: `https://<project-ref>.supabase.co/storage/v1/s3`.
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
| Distributed rate limiting | Upstash Redis (TLS) | `REDIS_URL=rediss://default:<password>@<host>:6379` |
| Scheduled deadline sweeps | Vercel Cron or external scheduler | `CRON_SECRET` + `GET /api/cron/deadlines` (see `docs/VERCEL_DEPLOYMENT.md` §2.3) |
| AI verification (optional) | OpenAI/Anthropic/Gemini/custom | `AI_VERIFICATION_PROVIDER`, `AI_VERIFICATION_API_KEY`, optional `AI_VERIFICATION_MODEL`/`AI_VERIFICATION_BASE_URL` |

With these configured, **Docker is only required for local development** (`docker compose up -d postgres redis`).

## 5. Security notes

- Never commit `.env` or the Supabase service role key; the API only needs the PostgreSQL URI and Storage S3 keys.
- Keep `EVIDENCE_REQUIRE_AUTH=true` in production; protected evidence routes then require a bearer token and participant authorization.
- Use a dedicated Supabase database password and rotate it if it ever appears in logs.
- The V1 contract address and deployment are unchanged by this setup.
