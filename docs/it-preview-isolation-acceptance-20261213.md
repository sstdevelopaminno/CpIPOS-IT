# Protected preview isolation acceptance

Candidate based on main 2ce3f3e36d75e4fbc08934d4e9fee4a40ec0b4de, including merged #253 and #255. Documentation only. Keep this PR open until first protected preview acceptance; do not merge to satisfy CI alone.

## Evidence and remaining blockers

- Environment helper and LINE session hardening merged in #255; passing CI is not actual credential separation.
- Direct service-role reads remain in tenant-data-router.ts; trial routing reads its own URL and key directly. Support push reads public URL and service-role variables directly before calling an external function. Verify all direct paths, aliases, build-time values and branch overrides against the staging inventory.
- Original LINE session secret was observed shared between Production and Preview. A differently named Preview secret does not remove original exposure. Require production-only scope, a private fresh staging key, no production communications root, and no reuse of chat-disclosed values.
- Verify isolated primary, IT, trial and communications targets, no production service-role keys, mail/push/payment integrations disabled or sandboxed, and scheduler/advanced monitoring disabled. No paid resource creation authorized. Do not set isolation verified true until evidence is complete.
- Verify GitHub environment main-only rule, independent authorized reviewer availability, token validity and Vercel Authentication coverage. Connector cannot establish these by itself. Keep administrator bypass disabled.
- Require all applicable exact-head PR workflows and independent review, then dispatch trusted main workflow with this open PR number and exact SHA only after isolation attestation. Record returned deployment ID and verify target, source SHA, protection and READY state. No retry before checking prior deployment ID.
- No production deploy, promotion, customer traffic, database mutation, credential rotation in production, or scheduler activation authorized. Server Monitor #250/#252 physical UAT and live limited-mode verification remain separate.
