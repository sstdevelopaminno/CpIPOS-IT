# IT CUSTOM protected schema preparation — RELEASE HOLD

This is a separate draft stacked on the reviewed PR #265 preflight
(`8c31e499817fe07c96a892f5a7b91ce4aa0514b1`). The actual candidate is
PR #263 (`edf717bf23ce3b71fc5eb6bf23bc10ab4f8367bc`).
Nothing in this change connects to a real database, creates or obtains credentials,
uses the POS118 credential path, changes an environment, or activates a deployment.
The protected capture job is hard-disabled and has no permissions or runnable
capture implementation. No dispatch, secret, or artifact path is configured.

## Verified preparation scope
- Immutable candidate fixture and pinned PostgreSQL image from #265;
  synthetic fixture only, disconnected local Docker network.
- Exact identity, READ ONLY transaction/default, expiring NOINHERIT login,
  SET-only membership and inherited read role; negative tests for short TTL,
  switched-off read-only default, table and column write grants, including outside
  selected schemas. The native parent is LOGIN-capable: the synthetic test
  mirrors this flag without a password, and requires the expiring child as
  session_user. Direct parent login is not authorized.
- A schema-only flag and TTL budget contract, no URI or endpoint accepted.
- Existing #265 synthetic dump, no-data TOC validation, restore and candidate
  verification continue independently. Green synthetic results are **not** live
  schema parity or Protected Preview.

## Separate activation gate — NOT approved or implemented here
1. Owner reviews a new exact SHA and independently confirms the official,
   project-bound, least-privilege, time-limited authorized database connection
   and budget; no general management token or reused credentials. Verify endpoint
   allowlist/project identity, session pooler, TLS hostname and trusted CA.
   Any need for issuance or modification of secrets, roles or environment
   protection requires separate authorization. Native read roles may have
   broad read/BYPASSRLS; that risk requires explicit owner acknowledgement.
   Supabase's experimental CLI login-role issuance API requires database:write
   (fine-grained database_write) even when read_only=true. Do not assume this
   management permission is simply read-only. No issuer or secret is provisioned.
2. Define complete reviewed schema inventory and scope, including application
   customizations in managed schemas. The global non-system write-grant
   proof is not a complete evaluation of every database privilege. Review
   transitive role grants, function execution, ownership, extensions, foreign
   metadata and safe exclusions before any real connection. The role proof now
   rejects non-system write grants globally (including outside selected schemas).
   No exception for managed operational extensions is configured; if any are
   present, the native route remains blocked until a separately authorized,
   reviewed plan or a strictly read-only connection is available. Fail on unknowns;
   no customer-row query, migration-history pull, job or HTTP execution.
3. Implement and independently review one-shot capture in a trusted protected
   runner from an immutable revision. Use explicit read-only role/session,
   bounded timeout and a selected schema-only archive with ACL/owners preserved.
   No raw SQL, schema, archive, credentials, endpoints or customer data in public
   repo, logs, artifacts or external storage; ephemeral private runner only.
   Reject unsafe TOC entries, unexpected grants, foreign/external jobs and
   incomplete managed-schema coverage. Disconnect before restore.
4. Verify disconnected staging restore, schema/ACL/RLS/function parity and
   pinned candidate isolation using synthetic fixtures; never connect a preview
   to Production. Fail closed and clean up on any discrepancy.
5. Only after verified staging, independently reviewed candidate and genuinely
   protected Preview, request approval for the exact release SHA. No merge,
   deployment, migration registration, billing changes or paid infrastructure
   are authorized by this preparation.

References: [Supabase Postgres roles](https://supabase.com/docs/guides/database/postgres/roles),
[Supabase CLI db dump](https://supabase.com/docs/reference/cli/supabase-db-dump).
