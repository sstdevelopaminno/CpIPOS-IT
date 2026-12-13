# Protected exact-HEAD IT preview

Manual-only deploy job from trusted main, using Vercel remote Git build rather than executing candidate code on the credential-bearing runner. The PR fixture never receives deployment credentials.

## Before enabling (owner review required)

- Merge this infrastructure PR only after exact-head CI and independent review. Create GitHub environment `it-vercel-preview` restricted to main with required reviewer. Do not remove approval or reuse the read-only preflight token.
- Privately configure `CPI_IT_VERCEL_PREVIEW_TOKEN` in that environment with the minimum available Vercel deployment permissions for the intended team. The API token is not intrinsically preview-only; keep it protected. No token in chat, git, logs or candidate build environment.
- Verify Vercel Authentication protects every preview. Verify Preview and any branch-specific overrides point only to isolated staging databases, disposable users and sandbox integrations, with production credentials absent, advanced monitoring and scheduler disabled, no outgoing customer mail or payments. Do not copy Production environment values to Preview. Only after this verification set environment variable `CPI_PREVIEW_ISOLATION_VERIFIED=true`; clear it if config changes. The gate does not read environment secret values and cannot prove isolation automatically. Do not buy protection, staging or other services without approval.
- Review candidate source independently, including build scripts and dependencies. Before dispatch confirm current PR HEAD, CI, and preview isolation again. Select `ISOLATED_PREVIEW_REVIEWED` only if actually verified. Required reviewer must verify exact SHA and isolation before granting environment approval.

## Run

Actions > IT protected exact-head preview > Run workflow > main. Supply an open non-draft same-repo PR number and its full 40-character HEAD SHA. The script checks the actual PR, current base, mergeability, required exact-head Web CI and CPI Security Gate and other returned PR workflow runs, project/team/repository/domain identity, and Vercel Authentication. It rechecks the PR before submitting the fixed-project Git deployment with SHA and no production target. Vercel remote Git build is intentional; no local candidate build with deployment token. The result is accepted only when deployment ID, project ID, Git source SHA, preview target and hostname match and state is READY. Any mismatch stops. If API schema, permission or protection differs, fail closed and inspect. No automatic retry after submission; inspect the recorded deployment ID to avoid duplicate builds.

## Limits

No production deploy, promotion, domain change, paid feature purchase, database migration, scheduler activation or UAT claim. READY is not authenticated UAT. This pipeline has no automatic merge. It does not validate independent review records by itself; reviewer and explicit attestation remain mandatory. Closed/merged PRs are rejected; test already released builds via post-release UAT instead. Fixture tests do not call live GitHub/Vercel. Verify real API behavior and isolation before first use. Production remains on the existing main-only release path.
