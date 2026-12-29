# AUREON — End-to-End Testing Guide (Playwright)

## Architecture
Playwright E2E specs live in `apps/web/e2e/` and use deterministic API route interception (`page.route("**/api/**")`) so **zero Testnet funds, zero private keys, and zero live RPC dependencies** are required for CI runs.

## Commands

```bash
# Install Chromium browser binary (first time only)
npx --prefix apps/web playwright install chromium

# Run full Playwright E2E suite (starts Next.js app automatically or reuses port 3000)
npm --prefix apps/web run test:e2e

# Run in interactive UI mode
npx --prefix apps/web playwright test --ui

# Optional live read-only Testnet verification against deployed Parent #2
npm --prefix apps/api run test:live
```

## Covered Journeys (`apps/web/e2e/aureon.spec.ts`)
The current Playwright suite contains 51 deterministic browser journeys covering
the protocol dashboards and workflows below.
1. Overview dashboard loading & real stroops/USDC rendering (zero mock drift).
2. Navigation across Parent Orders, Parent #2 detail view, and Child Orders.
3. Versioned Agreements display, mutual confirmation status, version count & SHA-256 display.
4. Verification Decision Matrix display (conflicting escalation, `INCONCLUSIVE`, and `ELIGIBLE_FOR_SETTLEMENT`).
5. Founder Desk, Provider Desk, Dispute Centre, Evidence pipeline + trust disclaimer, and Agents offline-DB notice.
6. API error banner & retry button (`502` response handling).
7. Responsive mobile viewport (`390×844`) menu drawer and navigation.
8. Negative UI guards: unconfirmed agreement hides activation button, disputed/settled children hide `Settle` action button, overdue review deadline surfaced on Founder Desk.
9. Transactions, MCP/A2A Interoperability, and Settings diagnostics.
