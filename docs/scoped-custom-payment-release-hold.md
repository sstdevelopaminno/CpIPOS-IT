# Two-tenant CUSTOM billing incident — release hold

This is a separate candidate from PR #262. It does not carry its workspace dependency changes or global CUSTOM UI behavior. It does not change the POS sales path, actual prices, existing contracts, billing cycles, settlement, receipts, stock or schedules.

Activation requires both (1) exact two tenant UUIDs in the server-only environment variable `IT_CUSTOM_BILLING_SCOPE_TENANTS`, and (2) the same two independently verified UUIDs in the database allowlist `public.it_scoped_custom_billing_tenants`. No real IDs are committed. Unconfigured code leaves other tenants on the existing behavior; if the app is configured but the SQL is missing or mismatched, the scoped RPC fails closed.

The SQL in supabase/verification is a **candidate only**, not part of the migration history. It must be reviewed and tested in isolated staging with no production credentials, then registered and installed separately only upon explicit approval. The new function locks the reviewed terms row, verifies version and pricing, creates or converts the pending payment request and (for quote conversion only) preserves existing scoped lifecycle/feature side effects atomically. Existing settlement remains the only paid activation authority. No receipt is issued by this function.

Release gates: exact-head CI including disposable SQL fixture; independent code/security review; original IT Vercel project identity and isolated protected preview; operator UAT with only synthetic fixtures; review scope configuration and rollback; explicit production approval. Do not disable the protected-preview guard or create a replacement project.
