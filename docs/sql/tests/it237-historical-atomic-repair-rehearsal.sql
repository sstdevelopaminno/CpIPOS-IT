\set ON_ERROR_STOP on
-- Disposable only; load after the P2 and real-settlement rehearsal.
alter table public.tenant_lifecycle_deletion_reviews add column lifecycle_kind text,add column service_ended_at timestamptz,add column access_grace_until timestamptz,add column deletion_review_at timestamptz,add column review_status text,add column mdm_release_required boolean default false,add column mdm_release_completed_at timestamptz,add column it_notified_at timestamptz,add column confirmed_by uuid,add column confirmed_at timestamptz,add column confirmation_note text,add column metadata jsonb not null default '{}',add column updated_at timestamptz;
alter table public.tenant_subscription_payment_requests add column provisional_access_granted_at timestamptz,add column provisional_access_revoked_at timestamptz,add column auto_check_status text;
create table public.tenant_subscription_support_requests(tenant_id uuid,billing_cycle_id uuid,payment_request_id uuid,reason_code text,source text,requested_by uuid,message text,status text,created_at timestamptz,updated_at timestamptz);
create table public.mdm_devices(tenant_id uuid,is_device_owner boolean,enrollment_mode text);
-- This dependency is stubbed only for the scheduler retention regression.
-- The full production billing cycle creation/sync path is NOT covered here.
create function app.ensure_tenant_subscription_billing_cycle(uuid,timestamptz) returns jsonb language sql as $fixture$
select jsonb_build_object('created',false,'reason',case when exists(select 1 from public.tenant_data_lifecycle l where l.tenant_id=$1 and l.lock_reason='tenant_deletion_confirmed') then 'tenant_deletion_confirmed' else 'fixture_dependency_not_exercised' end)
$fixture$;
grant select on public.tenant_subscription_receipts,public.tenant_subscription_support_requests,public.audit_logs to service_role;
grant update on public.tenant_lifecycle_deletion_reviews,public.tenant_billing_cycles to service_role;
-- Exact repository functions extracted by the CI runner, with registered suspended-review overlay.
\i :scheduler_file
\i supabase/migrations/20261114160500_review_suspended_tenants_after_retention.sql
\i supabase/migrations/20261114161500_preserve_confirmed_offboarding_lock_during_billing.sql
\i :historical_file
begin;
-- Historical fixture: make all five marker timestamps agree with authoritative contract.
update public.tenant_subscription_contracts set metadata='{"source":"cpipos_it_store_provisioning_p0"}' where id='30000000-0000-0000-0000-000000000004';
update public.tenant_data_lifecycle l set trial_started_at=c.started_at,trial_expires_at=c.ended_at,first_package_started_at=c.started_at,current_package_started_at=c.started_at,subscription_expires_at=c.ended_at,metadata='{"source":"cpipos_it_store_provisioning_p0"}',updated_at=now() from public.tenant_subscription_contracts c where c.tenant_id=l.tenant_id and c.id='30000000-0000-0000-0000-000000000004';
update public.tenant_billing_cycles set updated_at=now() where id='50000000-0000-0000-0000-000000000004';
update public.tenant_lifecycle_deletion_reviews d set lifecycle_kind='subscription',service_ended_at=c.ended_at,access_grace_until=c.ended_at+interval '2 months',deletion_review_at=c.ended_at+interval '2 months'+interval '30 days',review_status='watching',updated_at=now() from public.tenant_subscription_contracts c where c.tenant_id=d.tenant_id and c.id='30000000-0000-0000-0000-000000000004';
insert into public.audit_logs(tenant_id,action,target_id,before_data,after_data)
select tenant_id,'tenant_contract_dates_updated',id,'{"status":"trial"}',jsonb_build_object('status','trial','started_at',started_at,'ended_at',ended_at) from public.tenant_subscription_contracts where id='30000000-0000-0000-0000-000000000004';
create temporary table repair_snapshot as select c.tenant_id,to_jsonb(c) contract,to_jsonb(b) cycle,d.deletion_review_at floor,c.ended_at trial_end from public.tenant_subscription_contracts c join public.tenant_billing_cycles b using(tenant_id) join public.tenant_lifecycle_deletion_reviews d using(tenant_id) where c.id='30000000-0000-0000-0000-000000000004';
set local role service_role;
do $rehearse$
declare
 t uuid:='10000000-0000-0000-0000-000000000004';
 c uuid:='30000000-0000-0000-0000-000000000004';
 b uuid:='50000000-0000-0000-0000-000000000004';
 a uuid:='00000000-0000-0000-0000-000000000001';
 cv timestamptz; lv timestamptz; dv timestamptz; bv timestamptz; floor timestamptz; r jsonb;
begin
 select updated_at into cv from public.tenant_subscription_contracts where id=c;
 select updated_at into lv from public.tenant_data_lifecycle where tenant_id=t;
 select updated_at,deletion_review_at into dv,floor from public.tenant_lifecycle_deletion_reviews where tenant_id=t;
 select updated_at into bv from public.tenant_billing_cycles where id=b;
 r:=app.it237_reconcile_historical_trial_candidate(t,c,b,a,cv,lv,dv,bv,floor,'FIXTURE-APPROVAL',false);
 if r->>'applied' is distinct from 'false' or not exists(select 1 from public.tenant_data_lifecycle where tenant_id=t and lifecycle_status='expired') then raise exception 'dry run mutation'; end if;
 begin
  perform app.it237_reconcile_historical_trial_candidate(t,c,b,a,cv,lv,dv,bv,floor,'FIXTURE-APPROVAL',true);
  raise exception 'expected service role write denial';
 exception when others then if sqlerrm<>'historical_repair_maintenance_owner_required' then raise; end if; end;
end $rehearse$;
reset role;
do $owner$
declare
 t uuid:='10000000-0000-0000-0000-000000000004';
 c uuid:='30000000-0000-0000-0000-000000000004';
 b uuid:='50000000-0000-0000-0000-000000000004';
 a uuid:='00000000-0000-0000-0000-000000000001';
 cv timestamptz; lv timestamptz; dv timestamptz; bv timestamptz; floor timestamptz; r jsonb;
begin
 select updated_at into cv from public.tenant_subscription_contracts where id=c;
 select updated_at into lv from public.tenant_data_lifecycle where tenant_id=t;
 select updated_at,deletion_review_at into dv,floor from public.tenant_lifecycle_deletion_reviews where tenant_id=t;
 select updated_at into bv from public.tenant_billing_cycles where id=b;
 begin
  perform app.it237_reconcile_historical_trial_candidate(t,c,b,a,cv,lv,dv,bv,floor-interval '1 day','FIXTURE-APPROVAL',true);
  raise exception 'expected floor denial';
 exception when others then if sqlerrm<>'historical_retention_floor_not_approved' then raise; end if; end;
 r:=app.it237_reconcile_historical_trial_candidate(t,c,b,a,cv,lv,dv,bv,floor,'FIXTURE-APPROVAL',true);
 if r->>'applied' is distinct from 'true' then raise exception 'historical repair failed: %',r; end if;
 begin
  perform app.it237_reconcile_historical_trial_candidate(t,c,b,a,cv,lv,dv,bv,floor,'FIXTURE-APPROVAL',true);
  raise exception 'expected stale or repaired state denial';
 exception when others then if sqlerrm not in ('historical_lifecycle_conflict','historical_review_conflict','historical_repair_evidence_conflict') then raise; end if; end;
end $owner$;
do $check$
begin
 if not exists(select 1 from repair_snapshot s join public.tenant_data_lifecycle l using(tenant_id) join public.tenant_lifecycle_deletion_reviews d using(tenant_id) where l.lifecycle_status='trial' and l.first_package_started_at is null and l.current_package_started_at is null and l.subscription_expires_at is null and l.retention_until=s.floor and l.archive_after=s.floor and d.deletion_review_at=s.floor and d.lifecycle_kind='trial') then raise exception 'historical lifecycle invariant'; end if;
 if exists(select 1 from repair_snapshot s join public.tenant_subscription_contracts c using(tenant_id) join public.tenant_billing_cycles b using(tenant_id) where to_jsonb(c) is distinct from s.contract or to_jsonb(b) is distinct from s.cycle) then raise exception 'historical repair modified financial evidence'; end if;
end $check$;
-- Scheduler must lock expired trial access without shortening the approved floor.
-- Preserve the existing offboarding lock when exercising the patched scheduler.
update public.tenant_data_lifecycle set lifecycle_status='expired',access_locked=true,lock_reason='tenant_deletion_confirmed',subscription_expires_at=now()-interval '1 day' where tenant_id='10000000-0000-0000-0000-000000000002';
select app.refresh_subscription_billing_lifecycle((select trial_end+interval '9 days' from repair_snapshot));
do $scheduler$
begin
 if not exists(select 1 from public.tenant_data_lifecycle where tenant_id='10000000-0000-0000-0000-000000000002' and access_locked and lock_reason='tenant_deletion_confirmed') then raise exception 'confirmed offboarding lock lost'; end if;
 if not exists(select 1 from repair_snapshot s join public.tenant_data_lifecycle l using(tenant_id) join public.tenant_lifecycle_deletion_reviews d using(tenant_id) where l.lifecycle_status='expired' and l.access_locked and l.retention_until=s.floor and d.deletion_review_at=s.floor and d.review_status='retention_window') then raise exception 'retention floor lost after refresh'; end if;
 if exists(select 1 from repair_snapshot s join public.tenant_subscription_support_requests r using(tenant_id) where r.reason_code='trial_deletion_review_due') then raise exception 'premature review notification'; end if;
end $scheduler$;
rollback;
\echo IT237_HISTORICAL_ATOMIC_REPAIR_DRYRUN_AND_RETENTION_FLOOR_PASS
