# IT CUSTOM one-shot token preparation — RELEASE HOLD

Separate draft stacked on strict guard #266 at `f4f3af38b958f5a880f1270aee7afe44746616e9`.
The strict global write-grant rejection remains unchanged. Original fix #263 and
preflight #265 remain held. No live issuer, secret, credential, token, environment,
project setting, database connection, paid infrastructure or deployment is created.

## Proposal, not activation

- Official scoped PAT creation supports one selected project. Select only the
  CpiPOS-001 project, Database Read and write (the experimental CLI issuance API
  requires `database_write` even for `read_only: true`), no other capability,
  shortest Dashboard-supported expiry, and verify the review screen independently.
  A PAT is reusable until expiry/revocation; it is **not intrinsically single-use**.
  A future executor must allow one POST only, no retry/replay/redirect, no generic
  requests, no account-level tokens, no other project, no token logs. Immediately
  revoke the PAT in the Dashboard after the one call (including failure/timeout),
  remove the protected secret, and verify revocation before further work.
- Fixed POST path and body in the **mock** only; response must return native
  expiring login, nonempty credential, bounded TTL and adequate capture budget.
  The mock accepts only a dummy password. A future executor must keep the real
  password in memory and never return or persist it to a public destination.
  No caller-provided endpoint, shell, SQL, secret, credential or arbitrary scope.
- Native parent may read all tenant data (BYPASSRLS). It also has write grants on
  narrowly identified built-in operational extension objects. The proposed
  alternative proof requires exact relation/sequence kinds and ownership as
  extension members (pg_depend), rejects name-only or broader grants, and
  rejects any additional/missing write-capable relation or sequence. In a
  disconnected fixture, inert objects are assigned to an existing harmless
  extension; no pg_net or pg_cron is installed or enabled.
- This is an **object-set** contract, not a complete audit of each granted
  privilege, function, or default ACL. Before real activation, independently
  review the exact write privilege matrix, role membership, owner/function
  safety, extension versions/definitions, and capture/restore schema inventory,
  and explicitly approve the native BYPASSRLS/operational exception risk.
  No query of operational data or customer rows; no HTTP, scheduler functions,
  jobs, publication changes or external actions; no restore of unsafe metadata.
- Future protected runner must check immutable reviewed commit, protected
  environment approval, project and TLS identity, expiry/role proof in same
  trusted session context, read-only schema-only pg_dump, no raw export to repo,
  artifact, logs or other services; disconnect before isolated restore.
  Separate review and owner authorization needed for actual executor, scope
  evidence, credential delivery, secret configuration, issuer activation,
  capture and cleanup. No live implementation or workflow_dispatch today.

Both `protected-issuer` and #266 `protected-capture` remain hard disabled.

References: [Scoped PATs](https://supabase.com/docs/guides/platform/personal-access-tokens)
and [CLI login-role issuance](https://supabase.com/docs/reference/api/v1-create-login-role).
