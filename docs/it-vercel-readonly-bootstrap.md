# IT Vercel read-only bootstrap — release hold

Scope: independently review a minimal infrastructure change based on main 287dd7d3801e218c9f24196cef90d2fb73e0362f, not application release PR #241 or #239. PR #241 frozen source 9b70d5f4bb12e136341553e5a0b66a1bea9fcc09 and PR #239 f820b09a11b566997fc873829d20e4e9cae20241 remain unchanged.

## What changes

- Source vercel.json disables all automatic Git deployments, as in CpIPOS. Replace the existing manual Production recovery workflow with a manual GET-only identity preflight. No preview-create workflow, application code, migration, lockfile, domain, Vercel project settings or live data changes.
- Copy the exact four-scanner CPI Security Gate and its supporting rules/validators, plus exact-HEAD web CI, from frozen #241. These are unchanged scanners, not imported passing results. The old main application/dependency baseline remains intentionally unchanged; known earlier CodeQL/Semgrep/dependency findings may recur. No baseline exception, scanner suppression or authorization to merge on failure. If baseline fails, stop and obtain a separately reviewed reconciliation plan rather than expanding this PR silently.
- Static contract tests verify manual-only source policy and read-only boundaries; these do not prove Vercel settings or live credential access.

## Preconditions before any merge or workflow installation

1. Owner independently verify and disable automatic Production routing on BOTH linked Vercel projects (canonical cp-ipos-it-web and candidate it-cuttingpointinnovation). Verify that a main merge cannot create a Production deployment; source configuration in this PR is not proof of effective settings, and current main permits automatic deployment. No changes to project/domain settings are authorized by the bootstrap PR.
2. Require main protection, no bypass, independent review and all applicable exact-HEAD checks. A red baseline blocks bootstrap. Resolve required checks across concurrent PRs; do not require a missing check to pass by bypassing it. Existing #239 SQL/browser gates and #241 receipt gates remain mandatory for their respective release candidates.
3. Configure protected GitHub environment it-vercel-readonly with independent required reviewer, prevent self-review, no admin bypass, protected branch restriction. Verify effective policies in owner Dashboard. Only then configure a separately authorized truly read-only credential IT_VERCEL_READ_TOKEN at environment scope if available. Never reuse a broad production deployment credential or paste secrets into chat/logs. If such a credential cannot be provided, stop. GitHub environment API access may fail with the workflow token; fail closed and resolve authorization legitimately.
4. Separate explicit permission to merge after all above checks, no Production deploy. Bootstrap workflow must be installed on trusted main before manual dispatch. No dispatch from an unreviewed feature branch; no checkout or execution of candidate application code in the credential-bearing job.
5. Dispatch read-only workflow with target canonical or candidate and exact SHA (for example the reviewed PR #241 HEAD). Verify one target at a time. Only GET requests; 200 must match team, project ID, name, GitHub repository ID and owner. 401/403/404 are unresolved access failures. A successful GET verifies the separate credential and resource identity, not ChatGPT connector recovery, isolated runtime, deployment identity, or UAT.
6. Reconcile #241 with reviewed bootstrap changes later: same workflow file and security/config paths overlap, use strongest preflight checks and rerun all exact-HEAD checks. #239 remains frozen. No production, database or domain changes.

Company domain stays on canonical project. If no safe installation route exists, retain draft and release hold. A manual read-only project check via an authorized Dashboard remains a separate alternative.
