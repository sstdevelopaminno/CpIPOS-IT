#!/usr/bin/env bash
# Synthetic database only. Invoked after the historical repair fixture.
set -euo pipefail
fixture=docs/sql/tests/it237-historical-atomic-repair-rehearsal.sql
tmp=$(mktemp -d)
holder=""
trap 'if [[ -n "$holder" ]]; then kill "$holder" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
# Reuse exact historical fixture setup, not the previous rollback-only repair.
python3 - "$fixture" "$tmp/setup.sql" <<'PY'
import pathlib,sys
s=pathlib.Path(sys.argv[1]).read_text()
start=s.index("begin;\n-- Historical fixture:")
end=s.index("create temporary table repair_snapshot",start)
pathlib.Path(sys.argv[2]).write_text(s[start:end]+"commit;\n")
PY
psql -X -v ON_ERROR_STOP=1 -f "$tmp/setup.sql"
psql -X -v ON_ERROR_STOP=1 <<'SQL'
create table public.it237_race_snapshot as
select c.tenant_id,c.id contract_id,b.id cycle_id,to_jsonb(c) contract_snapshot,to_jsonb(b) cycle_snapshot,
d.deletion_review_at floor,c.ended_at trial_end
from public.tenant_subscription_contracts c
join public.tenant_billing_cycles b using(tenant_id)
join public.tenant_lifecycle_deletion_reviews d using(tenant_id)
where c.id='30000000-0000-0000-0000-000000000004';
SQL
ready() {
  local key="$1" found=0
  for attempt in {1..80}; do
    if [[ "$(psql -X -Atc "select count(*) from pg_locks where locktype='advisory' and classid=0 and objid=$key and granted")" == 1 ]]; then found=1; break; fi
    sleep 0.1
  done
  if [[ "$found" != 1 ]]; then cat "$tmp/holder.log"; exit 1; fi
}
# Opposite ordering: a real deletion refresh owns the fence first.
psql -X -v ON_ERROR_STOP=1 >"$tmp/holder.log" 2>&1 <<'SQL' &
begin;
select app.refresh_tenant_deletion_reviews(now());
select pg_advisory_xact_lock(239);
select pg_sleep(6);
commit;
SQL
holder=$!
ready 239
psql -X -v ON_ERROR_STOP=1 <<'SQL'
set statement_timeout='10s';
do $busy$
begin
 begin
  perform app.it237_reconcile_historical_trial_candidate(s.tenant_id,s.contract_id,s.cycle_id,'00000000-0000-0000-0000-000000000001',c.updated_at,l.updated_at,d.updated_at,b.updated_at,s.floor,'FIXTURE-RACE-APPROVAL',true)
  from public.it237_race_snapshot s join public.tenant_subscription_contracts c on c.id=s.contract_id
  join public.tenant_data_lifecycle l on l.tenant_id=s.tenant_id join public.tenant_lifecycle_deletion_reviews d on d.tenant_id=s.tenant_id
  join public.tenant_billing_cycles b on b.id=s.cycle_id;
  raise exception 'repair should have been denied while scheduler held fence';
 exception when lock_not_available then if sqlerrm<>'it237_reconciliation_busy_retry' then raise; end if; end;
end $busy$;
SQL
wait "$holder"
holder=""
# Re-read the actual revisions after the scheduler committed.
# Owner repair holds the fence through COMMIT; neither scheduler can start.
psql -X -v ON_ERROR_STOP=1 >"$tmp/holder.log" 2>&1 <<'SQL' &
begin;
do $repair$
declare r jsonb;
begin
 select app.it237_reconcile_historical_trial_candidate(s.tenant_id,s.contract_id,s.cycle_id,'00000000-0000-0000-0000-000000000001',c.updated_at,l.updated_at,d.updated_at,b.updated_at,s.floor,'FIXTURE-RACE-APPROVAL',true) into r
 from public.it237_race_snapshot s join public.tenant_subscription_contracts c on c.id=s.contract_id
 join public.tenant_data_lifecycle l on l.tenant_id=s.tenant_id join public.tenant_lifecycle_deletion_reviews d on d.tenant_id=s.tenant_id
 join public.tenant_billing_cycles b on b.id=s.cycle_id;
 if r->>'applied' is distinct from 'true' then raise exception 'repair did not apply: %',r; end if;
end $repair$;
select pg_advisory_xact_lock(240);
select pg_sleep(6);
commit;
SQL
holder=$!
ready 240
psql -X -v ON_ERROR_STOP=1 <<'SQL'
set statement_timeout='10s';
do $busy$
begin
 begin
  perform app.refresh_tenant_deletion_reviews(now());
  raise exception 'deletion refresh should have been denied';
 exception when lock_not_available then if sqlerrm<>'it237_reconciliation_busy_retry' then raise; end if; end;
 begin
  perform app.refresh_subscription_billing_lifecycle(now());
  raise exception 'billing refresh should have been denied';
 exception when lock_not_available then if sqlerrm<>'it237_reconciliation_busy_retry' then raise; end if; end;
end $busy$;
SQL
wait "$holder"
holder=""
psql -X -v ON_ERROR_STOP=1 <<'SQL'
-- Fresh retries after commit: no stale subscription review can overwrite trial.
select app.refresh_tenant_deletion_reviews(now());
do $check$
begin
 if not exists(select 1 from public.it237_race_snapshot s join public.tenant_data_lifecycle l using(tenant_id) join public.tenant_lifecycle_deletion_reviews d using(tenant_id)
 where l.lifecycle_status='trial' and d.lifecycle_kind='trial' and d.deletion_review_at=s.floor and l.retention_until=s.floor and l.archive_after=s.floor) then raise exception 'post-repair refresh overwrote floor or kind'; end if;
 if exists(select 1 from public.it237_race_snapshot s join public.tenant_subscription_contracts c on c.id=s.contract_id join public.tenant_billing_cycles b on b.id=s.cycle_id
 where to_jsonb(c) is distinct from s.contract_snapshot or to_jsonb(b) is distinct from s.cycle_snapshot) then raise exception 'repair changed financial evidence'; end if;
end $check$;
select app.refresh_subscription_billing_lifecycle((select trial_end+interval '9 days' from public.it237_race_snapshot));
do $check$
begin
 if not exists(select 1 from public.it237_race_snapshot s join public.tenant_data_lifecycle l using(tenant_id) join public.tenant_lifecycle_deletion_reviews d using(tenant_id)
 where l.lifecycle_status='expired' and l.access_locked and l.retention_until=s.floor and d.lifecycle_kind='trial' and d.deletion_review_at=s.floor and d.review_status='retention_window') then raise exception 'post-expiry refresh shortened retention'; end if;
end $check$;
begin isolation level repeatable read;
do $isolation$
begin
 begin
  perform app.refresh_tenant_deletion_reviews(now());
  raise exception 'expected snapshot isolation denial';
 exception when sqlstate '25001' then if sqlerrm<>'it237_reconciliation_read_committed_required' then raise;end if;end;
end $isolation$;
rollback;
SQL
echo IT237_HISTORICAL_SCHEDULER_TWO_SESSION_SERIALIZATION_AND_FLOOR_PASS
