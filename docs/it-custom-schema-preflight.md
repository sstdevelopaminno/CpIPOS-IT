# IT CUSTOM schema preflight — synthetic only

Scope: operations-only candidate for the separately held two-tenant CUSTOM billing
PR #263, pinned to `edf717bf23ce3b71fc5eb6bf23bc10ab4f8367bc`. It does not
modify PR #263, application code, protected Preview governance, production
settings, or migration history. No release approval is implied.

## What runs

This pull-request-only GitHub Actions job consumes no Supabase secrets, protected
environments, external DB connection or production bundle and has read-only repo
permissions. It checks out the exact reviewed SQL and smoke fixture from #263
without persisting Git credentials. It uses the pinned Supabase PostgreSQL 17
image already exercised by CPI POS-118, but not the POS-118 workflow, secrets or
role issuer. The local Docker context and both fresh container identities,
network-none, absence of published ports, host bind mounts, and privileged mode
are enforced. Only local synthetic roles and fixed databases are created.

The fixture begins with the original smoke test DDL before candidate installation.
A local synthetic NOINHERIT capture login switches to a read-only parent. The
test proves the identity and read-only transaction and deliberately verifies an
INSERT is rejected even with a temporary fixture grant, then revokes the grant.
The source contains synthetic canary rows and a set sequence. The archive is a
bounded custom-format schema-only dump; the TOC rejects rows, sequence state,
large objects, external connectivity and event-trigger entries.
The schema is restored into another verified isolated database with owners and
ACLs preserved. Deterministic catalog comparison covers relations, columns,
constraints, indexes, routine definitions and ACLs, triggers, and RLS policies.
Canary checks verify zero transferred rows, no restored sequence state, and
expected RLS/table grants. Only then is the exact candidate SQL applied and its
original synthetic fixture run (separate from the original concurrency CI).
No archive is uploaded, committed, retained as an artifact or printed.

## Explicit limitations and next gate

This tests the mechanism and scoped candidate against synthetic schema, not the
live schema, a real tenant, full production migration history, managed-schema
customizations, Supabase Auth/Storage, extension parity, physical settlement,
or protected application Preview; it is not a production-readiness pass.

There is deliberately no remote capture mode or credential-handling job, no
workflow dispatch, no protected environment references, no artifact upload and
no deployment. Before any genuine capture, independently review a separately
scoped follow-up for a native temporary read-only authorized connection, exact
project binding, role/expiry and TLS guards, bounded read-only pg_dump,
private in-runner handling, and outbound-work exclusion. The user must approve
the specific connection/access and any billable resource separately; never
reuse POS-118 credentials or issue a privileged token under this preflight.
Do not put customer rows, credentials, live schema archives or private function
definitions in this public repository, logs or artifacts. Keep PR #263 and
Production on RELEASE HOLD until genuine schema parity and all existing
Protected Preview/UAT and release governance requirements are met.
