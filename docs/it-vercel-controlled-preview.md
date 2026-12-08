# IT Vercel recovery and controlled preview

Status: release hold. This is an operator checklist, not deployment authorization.

## Approved identities

| Purpose | Project | Project ID |
| --- | --- | --- |
| Canonical Production (unchanged domain) | cp-ipos-it-web | prj_9jNjDHyctinDjnvCZ2Ya1zBJs38h |
| Candidate only | it-cuttingpointinnovation | prj_41vfoeFP7u1W1TJV0Gcg8nAJ8EYl |

Team: team_ZKmv6uQSU9QUyP08mxAr2YDI; repository: sstdevelopaminno/CpIPOS-IT; root: apps/backoffice-web. The existing vercel.json permits automatic Git deployment only on main. Both projects are linked to main; any future main update may trigger two builds. Do not merge during the release hold. Before an approved future release, explicitly review/resolve duplicate Git production routing with the owner without changing the live domain during recovery.

## Evidence and preflight

1. Distinguish ChatGPT MCP access (both IDs return 404/403), GitHub exact-SHA status (both success on 287dd7d), and actual authenticated UAT. A GitHub green status never proves OAuth recovery or runtime health. No API permission bypass.
2. Keep PR #239 frozen. For a separate candidate use the exact PR head SHA and review the diff, exact-HEAD CI, CPI Security Gate and independent review; administrator must enforce required checks and reviews on main. The security workflow, rules and redacted report validators from frozen PR #239 are now included byte-for-byte in this candidate. The historical results in docs/cpi-security-gate.md concern #239, not this candidate. Web CI explicitly checks out and verifies the PR head. All four scanners must pass anew. This branch still uses the main application and dependency baseline: known findings addressed by #239 may recur. Do not suppress findings, copy unrelated product code, or merge solely to make the gate green; reconcile verified fixes through independently reviewed integration.
3. The existing manual Production workflow is now GET-only in this proposed change. To use it after reviewed installation, first configure the `it-vercel-readonly` GitHub environment with independent required reviewers, no self-review/bypass and approved branch restrictions; if a genuinely read-only project-scoped token cannot be provisioned, do not dispatch. Set `IT_VERCEL_READ_TOKEN` privately at environment scope, never repository plaintext. The workflow verifies the exact SHA exists and the explicit Project ID/name/team/repository. It does not itself verify CI or authorize deployment.
4. Review candidate settings in Dashboard: framework Next.js, root apps/backoffice-web, Node 24.x, project Git link, Preview Authentication, isolated staging-only environment variables and disabled production integrations/schedulers. No copying production credentials into candidate Preview, no production data mutation, no unapproved migrations. The new project has previously deployed main via Dashboard but runtime configuration is unverified.
5. Only after explicit operator approval and independent review of the exact SHA, request a single manual **Preview** of the reviewed commit on the candidate via the Vercel Dashboard or an independently authenticated, authorized deployment channel. Confirm Preview target, commit SHA, Project ID and protection before executing. Do not use main or Production as a preview substitute. If the platform cannot guarantee the exact commit and Preview target, stop. Do not enable wildcard feature-branch auto-deploys. If no isolated credentials exist, use CI fixtures only; authenticated UAT remains pending.
6. Record exact Deployment ID, SHA, target, READY, protection and authenticated role-denial/desktop/mobile evidence. Preserve failures as pending, not pass. Independent review and all existing PR #239 gates remain mandatory. Do not merge, promote, move domains, activate scheduler or run production migrations under this recovery approval.

## Binding behavior

The control plane reads the canonical project by exact ID by default; the known candidate can be selected explicitly via server-only CPIPOS_IT_VERCEL_PROJECT_ID after operator approval. No fallback if the pinned project is denied, absent or linked to a different repository. Other repositories require a unique owner/repository match across the visible list; ambiguity fails closed. IT direct deployment through the control plane is held until a separate reviewed release authorizes it. No configuration is applied to either existing Vercel project by this PR.

## Security integration checkpoint — 2026-12-09
- Prior recovery HEAD 0c4dc6ee8d69b09b8e777a250b846494cfb657f0: Vercel GitHub status success for candidate deployment dpl_CeYtK5e4Mk2UUNEVhLrvtAhSB2zq, but direct project/deployment reads still denied. This is historical evidence only; changing HEAD invalidates release acceptance.
- No Vercel setting, domain, environment secret, deployment protection, or database mutation was made. Git integration on the candidate did create a preview automatically despite the checked-in main-only configuration; inspect effective project settings and isolated environment before using the preview. No authenticated UAT or direct deploy is authorized by the security-only commit.
- Main branch protection is still absent and no independent review is recorded. Do not merge. SQL/browser checks required for #239 must be rerun on the eventual reconciled release SHA.

## Finding remediation checkpoint — Security Gate #12 (9ebcefe)
- Actual logs: Semgrep 6 findings (4 constructed shell commands, 2 raw HTML assignments); CodeQL 6 findings (2 ReDoS, unsafe tag filtering, incomplete sanitization, service-worker origin check, user-controlled authorization bypass); dependency audit 119 advisories including 48 high and 7 critical; Gitleaks passed. Aggregate failed.
- Transfer only the reviewed-in-source remediation candidates and their regression tests, including the four registry-generated dependency files, from the frozen PR #239 HEAD f820b09a11b566997fc873829d20e4e9cae20241. This does not merge #239 or import its server monitor, SQL, schedulers or database migrations. All exact-HEAD results must be independently re-established on #241; source candidate results are not evidence of this HEAD.
- Receipt verification is now read-only POST with a bounded JSON body, Support authorization and rate limiting. No deletion operation was run; old cached clients must reload. Receipt DOM and developer process invocation change behavior; require physical receipt acceptance and Windows development smoke before release. A separate isolated Chromium fixture covers receipt DOM only, not authenticated runtime or hardware.
- No scanner suppression, audit ignore, dependency lockfile hand-edit, secret, database, or Vercel setting changes. Branch push can create a Git Integration preview automatically; isolation/protection remains unverified and runtime UAT is held. No merge or production release authorized.
