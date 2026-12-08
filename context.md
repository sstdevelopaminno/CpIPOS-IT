# CpIPOS IT Admin / IT Control Plane — Current Handoff Context

Last updated: 2026-12-09 (ICT)

## Mandatory workflow

Before answering or changing code:
1. Read this `context.md` from `sstdevelopaminno/CpIPOS-IT` branch `main` first.
2. Verify live GitHub state for CpIPOS-IT.
3. Verify the explicitly approved Vercel project/deployment. Distinguish connector authorization, GitHub deployment status and authenticated runtime evidence; do not create additional projects.
4. Verify only the Supabase state needed for the task.
5. Continue from **Immediate next action** below.
6. Change only relevant files; no broad refactor.
7. Run Typecheck → Lint → Test → Production Build.
8. Require exact-head CI, CPI Security Gate, independent approval, active branch protection and authenticated isolated Preview/UAT before merge.
9. After merge, verify Vercel Production on the exact merge commit.
10. Keep this file current.

If a task touches `sstdevelopaminno/CpIPOS` schema/runtime, read `docs/AI-GUARDRAILS-CPIPOS.md` and current CpIPOS context first, then verify live state. Do not use old-chat state when it conflicts with live sources.

## Deployment-efficiency rule

Vercel usage is cost-sensitive. Batch related UI/API work on one branch and move the branch ref only when the batch is ready for CI/Preview. Target roughly one final Preview + one Production deployment for a meaningful batch.

## Architecture boundaries

- `CpIPOS` = customer-facing POS/runtime/schema lane.
- `CpIPOS-IT` = company IT Control Plane / Backoffice.
- CpiPOS-001 `deejlitaivfnsbwqdugy` = Auth, tenant/store/branch/user/package/subscription/business authority.
- CpiPOS-002 `kawenyvpentwgugtzqec` = IT/MDM operational data: device registry/health/incidents/commands.
- Browser/device code never receives service-role credentials.
- Privileged IT operations stay server-side and important mutations require audit trail.
- Client code never chooses the Supabase project.
- Never reset FF0001, fabricate telemetry, or rewrite/delete customer order/payment/transaction history.
- Never mix IT feature development into a POS Production release.

## Vercel project identity and release hold — 2026-12-09

- Team ID: `team_ZKmv6uQSU9QUyP08mxAr2YDI`.
- Canonical Production: `cp-ipos-it-web` / `prj_9jNjDHyctinDjnvCZ2Ya1zBJs38h`; company domain remains assigned here.
- Owner-created candidate: `it-cuttingpointinnovation` / `prj_41vfoeFP7u1W1TJV0Gcg8nAJ8EYl`. Not authorized for company-domain cutover, Production data or release.
- Both projects are linked to the same repository and report GitHub Vercel success on main commit `287dd7d`; this is not proof of authenticated runtime readiness. Direct ChatGPT Vercel Project API 404 and Deployment API 403 persisted on both; internal cause is unconfirmed and repository configuration cannot grant OAuth access.
- Read-only IT Control Plane selection defaults to the canonical ID; `CPIPOS_IT_VERCEL_PROJECT_ID` may explicitly select the known candidate only after operator approval. Never fall back by project name or list order.
- Feature-branch automatic Vercel deployment remains disabled; use the [controlled preview runbook](docs/it-vercel-controlled-preview.md). Manual IT deployment paths stay on hold pending verified gates.
- PR #239 is frozen; this separate change does not alter its HEAD, CI or independent approval requirements. Do not merge either PR until its own applicable release gates are satisfied. Older context sections below are historical and do not authorize releases.
- No new projects, domain changes, database changes, production deployments, or automatic migrations during recovery.

## Current Production before PR #21

- CpIPOS-IT main: `35c418788ac901a24986f8a603aa6d45243954f4`.
- PR #20 is the current Production Dashboard bridge/readability release.
- GitHub Vercel status for `35c41878...` is success.
- CpiPOS-001 and CpiPOS-002 were live-verified healthy during the current IT work.

## PR #21 — all-menu Control Plane foundation

Branch: `feature/all-it-modules-connected-20260829`.

Purpose:
- every Sidebar menu has a real route;
- read-heavy pages use authenticated read-only Control Plane bridges rather than page-level Vercel service-role clients;
- module failures render inline retry/degraded UI instead of taking down the entire portal;
- Store Provisioning keeps its existing privileged mutation authority/audit flow;
- Devices/MDM remains read-only in this foundation and mutation-rich behavior must reuse PR #5/#6.

Shared module API:
- `GET /api/it-admin/v1/modules/[module]`
- authenticates current CpiPOS-001 IT Admin session;
- obtains the user access token server-side only;
- selects the correct data plane server-side;
- forwards the user bearer to the proper Supabase Edge Function;
- returns curated rows/summaries only;
- no service key, access token, PIN hash, raw Android metadata, or audit before/after payload is returned.

Primary bridge:
- CpiPOS-001 Edge Function `cpipos-it-module-primary`
- function ID `2131ca5c-5075-4c12-9a01-df1bf866e173`
- live version before the current Tenant-detail enrichment: 2

Operational bridge:
- CpiPOS-002 Edge Function `cpipos-it-module-operational`
- function ID `8ef11659-0aa4-4c09-97f8-7813865314b9`
- current live version: 1

Connected menu routes:
- `/it-admin`
- `/it-admin/tenants`
- `/it-admin/store-provisioning`
- `/it-admin/branches`
- `/it-admin/platform-users`
- `/it-admin/devices`
- `/it-admin/android`
- `/it-admin/printer`
- `/it-admin/packages`
- `/it-admin/entitlements`
- `/it-admin/monitoring`
- `/it-admin/incidents`
- `/it-admin/audit`
- `/it-admin/settings/language`

## POS login route separation

`/login/store` is not an IT Control Plane route. A user screenshot on `cp-ipos-it-web.vercel.app/login/store` correctly produced 404 because the IT Vercel app does not own the POS store-login route.

Rules:
- do not create a duplicate POS login flow inside CpIPOS-IT;
- do not guess a POS domain;
- no IT menu/button should point to `/login/store` on the IT domain;
- if a future Tenant action needs “Open POS”, resolve the existing POS URL from an approved server-side config/contract only.

Repository search found no `/login/store` reference in CpIPOS-IT.

## Tenants / Stores — detail and capacity pass

`/it-admin/tenants` uses the dedicated client-side `TenantDirectoryConsole` and remains read-only. It must not create, reset, suspend, or mutate Production tenant data during smoke testing.

Authority reused instead of creating new schema:
- `public.it_admin_tenant_summary_v` already exists on CpiPOS-001 with `security_invoker=true`.
- It provides tenant/package/contract/branch/device/session/shift summary fields.
- Package quota fields come from the existing `subscription_packages` authority.
- Tenant user-role counts come from `user_branch_roles`, counting distinct users per tenant.
- Active access code / Store Code comes from `tenant_access_codes`; internal tenant code remains `tenants.code` / the summary-view `code` field.

Tenant directory main surface:
- summary cards for total stores, active stores, Trial stores, branches, registered devices, and users;
- search by store name, Store Code, internal code, Owner, package, or contract state;
- active/inactive store filter;
- table shows Package + Contract, active/total branches, active/total registered devices, distinct users, Active POS Sessions, Open Shifts, and store status;
- loading, empty, error, retry, refresh states;
- no `/login/store` link.

Tenant detail modal:
- Store Code / internal code / Owner / last update;
- Package / package code / quota mode;
- contract status/start/end;
- branch, device, and user usage versus package quota;
- Owner/Manager/Staff distinct-user counts;
- monthly bill limit, package storage limit, retention months when defined;
- Active POS Sessions and Open Shifts runtime snapshot;
- links to Branches and Devices/MDM.

Semantics:
- `active_device_count` in the CpiPOS-001 summary view is registry/control-plane state, not Online/Health telemetry.
- Online/Health must continue to come from real CpiPOS-002 telemetry only.
- no synthetic health is allowed.
- no customer order/payment/transaction row contents are returned by the Tenant bridge.

Live read-only diagnostic snapshot during this pass showed 4 tenants (3 active / 1 inactive), with Trial/active/cancelled contract states and existing branch/device/user/session/shift counts. These values are diagnostic only and must never be hard-coded into the UI.

## IT content scrolling

The IT App Shell keeps the Sidebar and Topbar stable while the right-side page content scrolls independently.

Implementation contract:
- `(it-admin)/it-admin-scroll.css` is imported only by the IT route layout;
- the IT workspace is constrained to `100dvh` with outer overflow hidden;
- the direct `<main>` content pane is the vertical scroll container with `overflow-y:auto`, `min-height:0`, stable scrollbar gutter, and contained overscroll;
- the Sidebar keeps its existing independent scrolling and hidden scrollbar behavior;
- this must work on Desktop and Tablet and must not modify global layout behavior outside the IT Admin route segment.

## Dashboard Control Plane

Dashboard uses authenticated read-only bridges:
- CpiPOS-001 `cpipos-it-dashboard-primary`, function ID `3c058166-11d6-4045-965e-e14c9bc37612`.
- CpiPOS-002 `cpipos-it-dashboard-operational`, function ID `498c99d5-2edb-4602-b7dd-8a4e3eac321b`.

Real-data semantics:
- store open/closed = CpiPOS-001 `tenants.is_active`;
- store online = CpiPOS-002 `it_devices.last_seen_at` within the configured window;
- registry Active must never be presented as Online/Healthy without telemetry;
- database row totals may be approximate PostgreSQL live statistics and must be labelled accordingly.

## Store Provisioning

Store Provisioning P0 is installed and remains the only approved create-store mutation path.
- opening/smoke-testing the page must never create a Production tenant;
- final submit creates persistent control-plane records and requires explicit user approval;
- mutation stays server-side, service-role protected, and audited.

## Phase 3 — Devices / MDM

Reuse existing PRs after the read-only navigation/Tenants foundation is accepted:
- PR #5 — Device Enrollment / MDM support console.
- PR #6 — telemetry / pairing / command ACK bridge.

Do not create a second MDM implementation. Real telemetry only.


## Security audit 2026-09-15

Local audit note: `docs/SECURITY-AUDIT-2026-09-15.md`.

Implemented hardening:
- `POST /api/it-admin/v1/mdm/commands` now queues/audits only sanitized MDM command payloads.
- MDM policy rejects secret-like payload keys, blocked prototype keys, unsupported values, excessive depth/key/array counts, overly long strings, and oversized serialized payloads.
- The MDM route also rejects oversized request bodies by `content-length` before JSON parsing.

Follow-up: extend shared request-size and audit-metadata sanitization to the remaining privileged IT Admin mutation routes.

## Immediate next action

1. Verify exact PR #21 head before moving it; do not overwrite concurrent work.
2. Validate the combined Tenant-detail + independent-content-scroll batch with Typecheck → Lint → Test → Production Build and exact-head Vercel Preview.
3. Ensure the checked-in `cpipos-it-module-primary` Tenant implementation matches the deployed CpiPOS-001 Edge Function before Production acceptance.
4. Authenticated-smoke `/it-admin/tenants`: real data, search, status filter, contract/quota/runtime modal, refresh/error handling, and content-pane vertical scrolling.
5. Confirm Topbar/Sidebar remain stable while the right content pane scrolls on Desktop/Tablet.
6. Confirm `/login/store` remains outside the IT app and no Tenant action points to the IT-domain `/login/store` path.
7. Keep Tenant mutations read-only; do not reset/modify FF0001 or other Production tenants for smoke testing.
8. PR #21 is still Draft. Do not bypass the Draft gate with force/direct-main changes. When Ready is available, merge only the exact validated head.
9. After Tenants is accepted, polish the next menu: Branches, reusing the existing CpiPOS-001 branch authority and module bridge.


## LINE OA external Support Gateway checkpoint — 2026-10-04

Branch: `feat/line-support-gateway-20261004`.

Purpose:
- LINE OA is the entry surface only; canonical chat remains CpIPOS Support Chat.
- Customer LIFF endpoint: `/support/line`.
- First binding: verified LINE ID token + six-digit store identifier + Owner-email OTP.
- Store code alone is never authentication.
- Re-entry after successful binding uses verified LINE identity plus the active binding.
- External support session is a signed HttpOnly 30-minute cookie and binding state is re-checked server-side.
- Customer messages use the existing signed cross-project Support Chat bridge and mirror into CpiPOS-001 `support_chat_heads`, preserving the IT inbox/notification path.
- Canonical message history remains in CpiPOS-Communications.

Source migration:
- `supabase/migrations/20261004133000_line_support_gateway_identity.sql`
- adds server-only `line_support_bindings` and `line_support_verification_challenges`.
- migration is source-only on this checkpoint and must not be treated as applied to Production until PR validation and explicit deployment.

Required deployment configuration:
- `NEXT_PUBLIC_LINE_LIFF_ID`
- `LINE_LOGIN_CHANNEL_ID`
- `LINE_SUPPORT_SESSION_SECRET` (server-only, minimum 32 characters)
- existing Support Mail bridge configuration for first-binding OTP delivery.

Release gate:
1. Draft PR from this branch only; no direct `main` write.
2. Typecheck → Lint → Test → Production Build must pass.
3. Apply the additive migration to CpiPOS-001 only after code validation.
4. Run Supabase security/performance advisors after migration.
5. Configure LINE Login/LIFF and deployment env before production smoke.
6. Smoke from LINE OA: first OTP bind, repeat one-tap entry, IT receive/reply, customer receive, customer close, IT close, session expiry/logout.
7. Do not create a replacement Vercel project if connector visibility remains limited; use GitHub exact-commit status as the release gate.

This checkpoint supersedes the older PR #21 immediate-next-action note for the LINE Support task; PR #21 is no longer the active support-gateway work item.


### LINE Support production database checkpoint — 2026-10-04

- Applied migration `line_support_gateway_identity` to CpiPOS-001 successfully.
- `public.line_support_bindings`: RLS enabled; no `anon` or `authenticated` table grants; `service_role` only.
- `public.line_support_verification_challenges`: RLS enabled; no `anon` or `authenticated` table grants; `service_role` only.
- Initial row counts after migration: bindings = 0, challenges = 0.
- Supabase security advisor reports `rls_enabled_no_policy` INFO for these two tables. This is intentional: the tables are server-only and deny client roles by grant boundary + RLS; no client policy should be added.
- Confirmed LINE Login Channel ID: `2011852850`.
- Confirmed LIFF ID: `2011852850-5tjQo09l`.
- Confirmed LIFF endpoint: `https://cp-ipos-it-web-git-feat-line-1ecbd3-sstdevelopaminnos-projects.vercel.app/support/line`.
- LIFF scopes: `openid profile`; size Full; Scan QR off; Module mode off.
- Exact-head CI and Vercel deployment were green after wiring the confirmed LINE identifiers.


### LINE Support env reload checkpoint — 2026-10-04

- Vercel project `cp-ipos-it-web` now has server-only `LINE_SUPPORT_SESSION_SECRET` configured for Production and Preview.
- Production redeployment is required so the merged LINE Support gateway loads the new secret at runtime.
- No application behavior change is introduced by this checkpoint.


## 2026-12-09 — Deployment architecture parity (PR #241 candidate)
- Source configuration proposes disabling all automatic Git deployments, as in CpIPOS main; verify effective configuration on both projects before any merge.
- IT Preview requests are routed to a distinct protected, SHA-pinned workflow with verify-only default. The server feature flag is off by default. No direct IT Production or IT merge from the Control Plane during recovery. See docs/it-vercel-controlled-preview.md for bootstrapping, review and isolation requirements.
- Historical release checkpoints only apply to their exact HEAD. No production deployment, project/domain changes, database changes or release approval is authorized by this patch.
