# AUREON — Product Requirements Document

## Vision
AUREON is the transaction assurance layer for the autonomous economy, enabling agents and human operators to bind work delegation directly to escrow-backed financial accountability.

## Core Capabilities
1. **Agent identity & participation** — Wallet-based Stellar identities, role assignment, and optional off-chain agent directory.
2. **Commercial obligation creation** — Parent orders specifying `owner`, `approver`, and `total_budget`.
3. **Hierarchical work delegation** — Child work orders allocated strictly within parent budget constraints.
4. **Budget allocation & enforcement** — On-chain overflow-checked math preventing over-allocation.
5. **Escrow-backed funding** — Exact-amount token transfer into the Soroban contract.
6. **Evidence-backed work submissions** — Off-chain deliverable storage with SHA-256 digests anchored on-chain.
7. **Acceptance & rejection workflows** — Approver-authorized review with required rejection reasons.
8. **Dispute management** — Provider-initiated disputes resolved by parent owner (`ReleasePayment` or `UpholdRejection`).
9. **Conditional settlement** — Permissionless settlement strictly after acceptance, paying only the recorded provider.
10. **Refunds & financial reconciliation** — Remaining escrow refunded only after all child obligations close.
11. **Transaction history & auditability** — Live Soroban reads, Horizon ledger history, explorer links, and audit log schema.
12. **External agent interoperability** — Scoped MCP JSON-RPC 2.0 tools and A2A Agent Card (`/.well-known/agent.json`).

## Trust & Evidence Boundaries
An on-chain SHA-256 hash records that a specific byte sequence was referenced at ledger time. It does **not** independently establish the truth, accuracy, or quality of an off-chain deliverable.

## MVP Scope
- One parent obligation delegating to child provider agents (tested reliably with 1 parent + 2 children, as demonstrated in live Parent #2).
- No autonomous AI signing keys; humans or external authorized signers approve financial actions.
- No recursive sub-delegation in MVP.
