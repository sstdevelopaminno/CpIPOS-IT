# Dedicated protected preview smoke candidate

Documentation-only candidate for the initial protected remote Git Preview of PR #253 infrastructure. Base: 53da3bdf0d0f9c52a4123ff43cf9e8583fc843cf. No runtime, dependency, workflow, database, scheduler or production changes.

## Release hold

- Require exact-head Web CI, CPI Security Gate, other applicable PR checks and independent review. Keep main protection and required environment approval.
- Owner UI evidence shows main-only GitHub environment restriction and a configured secret name; credential validity, reviewer availability and effective Vercel authentication scope still need verification.
- The original LINE_SUPPORT_SESSION_SECRET was observed scoped to Production and Preview. Adding a differently named Preview secret does not remove the original from Preview. Current sessionSecret() reads LINE_SUPPORT_SESSION_SECRET and falls back to CPIPOS_COMMUNICATIONS_HMAC_SECRET. Do not deploy while any production credential can reach Preview. A temporary value disclosed in chat must not be reused. Preserve production credential and independently verify safe scope separation.
- Verify actual Preview data targets, branch-specific variables, defaults in source, no real customer integrations, disabled schedulers and no production credentials before setting CPI_PREVIEW_ISOLATION_VERIFIED=true or selecting ISOLATED_PREVIEW_REVIEWED. Keep false until verified. No new paid resources authorized.
- Verify exact target project, team, repository and domain using protected pipeline. A successful fixture is not a live deployment. READY is not authenticated UAT.
- PR #250/#252 production physical UAT and limited-mode acceptance remain separate and unverified. No checkpoint or production release authorization is implied.
