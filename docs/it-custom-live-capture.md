# IT CUSTOM live executor preparation — RELEASE HOLD

Stacked on #267 at `3ffa816e0aa355755910581dd6b13825167b1b8c`. No live job
is enabled. The new executable implements the proposed fixed issuer HTTP POST
and bounded PG17 schema-only capture; tests use a mock issuer and disconnected
database fixture. No actual token, secret, connection, role issuance, schema
capture, project changes, or deployment by this PR.

## Controls

- One attempt even on failure, fixed project and endpoint, TLS/official CA
  certificate pin, no redirects/proxies/retries or generic API call. Scoped PAT
  format alone does not prove the project/permission scope: verify the owner's
  Dashboard evidence for one project and only Database Read and write, shortest
  supported expiry. The issuer token must be manually revoked immediately after
  use, including failure; a PAT is reusable until revocation/expiry. Never send
  a token through chat, logs, ordinary repository variables or files.
- Verify exact dedicated branch push workflow, immutable workflow SHA and exact approved SHA, explicit owner attestations for verified scope and approved exception risk, hosted Linux,
  first run attempt, dependency checks before token use, explicit READ ONLY
  session, expiring native child identity and SET-only role, exact extension
  object membership and effective write/maintenance/reference grant matrix.
  Preserve previous strict policy separately. The native parent may read every
  tenant (BYPASSRLS), so use this fixed catalog-only proof and schema-only dump,
  never query business rows.
- Capture in a private temporary directory with bounded timeout and file size,
  no data, no migration-history schema, publications or subscriptions, and no
  external metadata. Source credentials removed before isolated restore.
  Synthetic rehearsals also run the exact multi-command psql proof protocol, with inert fixture role names. The proof and pg_dump use separate read-only connections with the same fixed
  role/endpoint; the public catalog fingerprint detects selected definition
  drift, but this is not a guarantee of a common snapshot or full parity.
- Restore in pinned, fresh network-none container; no host binds, ports, or
  source credentials. Revoke scheduler execution in local configuration, no
  job rows; reject unsafe/data/external TOC entries and exclude all event
  trigger TOC entries, including their comments/labels. Verify count against
  source metadata, verify no event triggers locally, preserve owners and ACLs.
  This is deliberately **not** full parity (event triggers, migration-history
  schema and publications excluded). Compare a defined public object
  fingerprint with logical surviving-column ordinals rather than physical attnum gaps; verify the immutable candidate in the disconnected restore
  using only synthetic fixtures. Incompatible real constraints or missing
  metadata must fail closed; never weaken checks to obtain a green result.
- The live invocation path is present for review, but the job is hard disabled;
  the dedicated protected Environment it-custom-schema-capture was created
  and verified with one exact branch rule (ops/it-custom-live-capture-20261228), required
  reviewer, self-review prevented and administrator bypass disabled; no
  secrets or variables. A push to this exact branch now triggers a separate
  credential-free runner/tool/image preflight, not the live job. No main
  merge is needed to test the branch workflow. Future activation requires
  a separately reviewed change to the hard lock, independently triggered
  run and environment approval by a different authorized reviewer, exact
  approved SHA and scope/exception attestations, isolated runner, and
  immediate PAT revocation/removal from secret storage. Never weaken the
  self-review rule to get past a blocked run. Owner approval required.
- Success of synthetic CI or even a scoped live restore is not protected
  Preview, full schema parity or release approval. No real billing data, no
  migration registration, no merge/deploy or paid infrastructure authorized.
