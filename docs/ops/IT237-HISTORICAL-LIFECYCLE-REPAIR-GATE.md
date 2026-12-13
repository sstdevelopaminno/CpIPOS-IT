# IT237 historical lifecycle reconciliation and release gate

Related: #237, #238, sstdevelopaminno/CpIPOS#704.

## Evidence and decision
Production read-only inspection confirms an unexpired trial with an expired lifecycle and runtime, paid-start/expiry markers, no payment request, settlement or receipt, an unpaid open billing cycle, a watching subscription deletion review, a queue row, and retention/archive deadlines before the contractual end. The contract-date audit records trial before and after the change. The first writer of the expired status is not proven. No production identifiers or financial values are recorded here.

The generic trial correction RPC intentionally rejects this case. Do not make a direct lifecycle update, erase paid markers, cancel a bill, shorten retention, reset deletion/MDM decisions, mark paid, or grant Warehouse entitlement merely to pass the release gate.

## Historical repair procedure (not executable authorization)
1. Capture authoritative approved trial contract window, contract/lifecycle/runtime revisions, original provisioning evidence, date correction audit, billing-cycle provenance, verified payment evidence, deletion review/queue and retention policy. Secure evidence outside GitHub.
2. Require a tenant-specific approved repair plan: reconcile trial status and invalid paid markers only if the evidence proves those markers are erroneous; preserve settlement, receipt, pricing, billing period and entitlement facts. Treat any ambiguous evidence as a hard stop.
3. Determine correct retention/archive and review dates from the governing policy and approved contract; do not automatically reduce the existing retention protection. Preserve any manual deletion or MDM decisions. No bulk refresh as repair.
4. Rehearse a separately reviewed atomic, scoped repair on a disposable schema with optimistic revision checks, shared tenant/lifecycle/contract lock order, immutable financial snapshots and audit. No repair execution in this PR.
5. Confirm runtime projection, unchanged contractual dates/financial facts, rerun Warehouse entitlement check. An authentic trial still fails Warehouse's current active-only policy; trial access requires a separate explicit product authorization.

## Release evidence
- Registered migration 20261206174038 must stay byte-identical to candidate.
- Full settlement test must execute the real settlement RPC and its production-schema dependencies, including a concurrent correction, verified-bank idempotent replay, and immutable settlement/receipt checks. Simulated race coverage is not equivalent.
- Verify production paid reconciliation definition differs only by the trial guard, and review actual privilege and trigger parity.
- CI fixture backup/restore verifies synthetic PostgreSQL only. Production backup recovery point, protected backup checksum, successful isolated restore and post-restore integrity verification must be evidenced separately. Never restore over the live database to prove a backup.
- Require exact-head code and security review, full CI, and production restore evidence before merge/deployment. Keep #704 inactive until the independent entitlement, migration and physical UAT gates are met.
