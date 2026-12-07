-- Forward overlay: serialize scheduler candidate snapshots with historical repair.
-- No customer data mutation, no rewrite of earlier registered migrations.
begin;
create function app.it237_acquire_reconciliation_fence()
returns void language plpgsql volatile security invoker
set search_path=pg_catalog
as $fence$
begin
  -- Fresh statement snapshots are required after successful admission.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'it237_reconciliation_read_committed_required' using errcode='25001';
  end if;
  -- Nonblocking admission avoids deadlocks with pre-existing row locks.
  -- All three writers share this transaction-scoped key. Retry the entire
  -- transaction on 55P03. Nested billing -> review calls are reentrant.
  if not pg_try_advisory_xact_lock(237,20261207) then
    raise exception 'it237_reconciliation_busy_retry' using errcode='55P03';
  end if;
end $fence$;
revoke all on function app.it237_acquire_reconciliation_fence() from public,anon,authenticated;
grant execute on function app.it237_acquire_reconciliation_fence() to service_role;
do $patch$
declare
  f regprocedure;
  d text;
  anchor text;
  replacement text;
begin
  foreach f in array array[
    'app.refresh_tenant_deletion_reviews(timestamptz)'::regprocedure,
    'app.refresh_subscription_billing_lifecycle(timestamptz)'::regprocedure,
    'app.it237_reconcile_historical_trial_candidate(uuid,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,text,boolean)'::regprocedure
  ] loop
    d:=pg_get_functiondef(f);
    if strpos(d,'perform app.it237_acquire_reconciliation_fence();')>0 then continue; end if;
    if f='app.refresh_tenant_deletion_reviews(timestamptz)'::regprocedure then
      anchor:=E'begin\n  with candidates as (';
      replacement:=E'begin\n  perform app.it237_acquire_reconciliation_fence();\n  with candidates as (';
    elsif f='app.refresh_subscription_billing_lifecycle(timestamptz)'::regprocedure then
      anchor:=E'begin\n  for v_row in';
      replacement:=E'begin\n  perform app.it237_acquire_reconciliation_fence();\n  for v_row in';
    else
      anchor:=' -- Shared settlement lock order. NOWAIT on review/billing to avoid waiting';
      replacement:=E' perform app.it237_acquire_reconciliation_fence();\n'||anchor;
    end if;
    if (length(d)-length(replace(d,anchor,'')))<>length(anchor) then
      raise exception 'it237_concurrency_overlay_definition_drift: %',f;
    end if;
    execute replace(d,anchor,replacement);
  end loop;
end $patch$;
commit;
