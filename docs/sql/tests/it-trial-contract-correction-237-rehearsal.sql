\set ON_ERROR_STOP on
-- Fresh disposable PostgreSQL database only; never execute against production.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema app;
create table public.tenants(id uuid primary key,package_id uuid not null,is_active boolean not null);
create table public.users_profiles(id uuid primary key,platform_role text not null,is_active boolean not null,archived_at timestamptz);
create table public.tenant_subscription_contracts(id uuid primary key,tenant_id uuid not null references public.tenants,package_id uuid not null,status text not null,started_at timestamptz,ended_at timestamptz,billing_interval text,amount_per_cycle numeric,metadata jsonb,updated_at timestamptz not null);
create table public.tenant_data_lifecycle(tenant_id uuid primary key references public.tenants,lifecycle_status text not null,data_home text not null default 'primary',desired_data_home text not null default 'primary',migration_status text not null default 'idle',first_package_started_at timestamptz,current_package_started_at timestamptz,subscription_expires_at timestamptz,payment_review_status text not null default 'none',lock_reason text,access_locked boolean not null default false,retention_until timestamptz,archive_after timestamptz,trial_started_at timestamptz,trial_expires_at timestamptz,updated_at timestamptz);
create table public.tenant_subscription_runtime(tenant_id uuid primary key references public.tenants,lifecycle_status text,access_locked boolean,expires_at timestamptz);
create table public.tenant_subscription_payment_requests(id uuid primary key,tenant_id uuid references public.tenants);
create table public.tenant_subscription_settlements(id uuid primary key,tenant_id uuid references public.tenants,package_id uuid,billing_cycle_id uuid,created_at timestamptz,amount_received numeric,bank_reference text);
create table public.tenant_billing_cycles(id uuid primary key,tenant_id uuid references public.tenants,package_id uuid,status text,amount_paid numeric,amount_due numeric,period_start date,period_end date,updated_at timestamptz,created_at timestamptz,metadata jsonb);
create table public.tenant_subscription_receipts(id uuid primary key,billing_cycle_id uuid,issued_at timestamptz,package_snapshot jsonb,receipt_number text,amount numeric);
create table public.tenant_subscription_receipt_annotations(receipt_id uuid primary key,tenant_id uuid,correction_note text,updated_at timestamptz,updated_by uuid,metadata jsonb);
create table public.tenant_lifecycle_deletion_reviews(tenant_id uuid primary key);
create table public.it_tenant_deletion_review_queue(tenant_id uuid primary key);
create table public.audit_logs(tenant_id uuid,actor_user_id uuid,actor_role text,action text,target_table text,target_id uuid,metadata jsonb,user_id uuid,role text,module text,entity_type text,entity_id text,before_data jsonb,after_data jsonb);
-- Minimal production-contract fixtures, not a full production schema restore.
create function app.billing_period_end_date(p_start date,p_interval text) returns date language sql immutable as $$select (p_start+case when p_interval='yearly' then interval '1 year' else interval '1 month' end)::date$$;
create function app.fixture_sync_runtime() returns trigger language plpgsql as $$
begin
 insert into public.tenant_subscription_runtime values(new.tenant_id,new.lifecycle_status,new.access_locked,case when new.lifecycle_status='trial' then new.trial_expires_at else new.subscription_expires_at end)
 on conflict(tenant_id) do update set lifecycle_status=excluded.lifecycle_status,access_locked=excluded.access_locked,expires_at=excluded.expires_at;
 return new;
end $$;
create trigger fixture_sync_runtime after insert or update on public.tenant_data_lifecycle for each row execute function app.fixture_sync_runtime();
grant usage on schema public,app to service_role;
grant select,update on public.tenants,public.tenant_subscription_contracts,public.tenant_data_lifecycle to service_role;
grant select on public.users_profiles,public.tenant_subscription_payment_requests,public.tenant_subscription_settlements,public.tenant_billing_cycles,public.tenant_lifecycle_deletion_reviews,public.it_tenant_deletion_review_queue to service_role;
grant select,insert,update on public.tenant_subscription_runtime to service_role;
grant insert on public.audit_logs to service_role;
\i :migration_file
create trigger trg_sync_admin_contract_billing_period after update of started_at,ended_at,metadata on public.tenant_subscription_contracts for each row execute function app.sync_admin_contract_billing_period();
revoke execute on function app.reconcile_subscription_billing_period_to_contract(uuid,uuid,text) from public;
grant execute on function app.reconcile_subscription_billing_period_to_contract(uuid,uuid,text) to service_role;
insert into public.users_profiles values('00000000-0000-0000-0000-000000000001','it_admin',true,null),('00000000-0000-0000-0000-000000000002','tenant_user',true,null);
insert into public.tenants values('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',true),('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',true);
insert into public.tenant_subscription_contracts select '30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','trial',now()-interval '5 days',now()+interval '2 days','monthly',1500,'{}','2026-01-01';
insert into public.tenant_data_lifecycle(tenant_id,lifecycle_status,trial_started_at,trial_expires_at,retention_until,archive_after) values('10000000-0000-0000-0000-000000000001','expired',now()-interval '5 days',now()+interval '2 days',now()+interval '90 days',now()+interval '90 days');
set role service_role;
do $$
declare t uuid:='10000000-0000-0000-0000-000000000001'; c uuid:='30000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; s timestamptz:=now()-interval '5 days'; e timestamptz:=now()+interval '7 days'; r jsonb; v timestamptz;
begin
 r:=public.it_correct_trial_contract_dates_v1(t,c,a,'2026-01-01',s,e,'fixture evidence');
 if r->>'lifecycle_status'<>'trial' then raise exception 'expected corrected trial: %',r; end if;
 select updated_at into v from public.tenant_subscription_contracts where id=c;
 r:=public.it_correct_trial_contract_dates_v1(t,c,a,v,s,e,'fixture replay');
 if r->>'reason'<>'already_current' then raise exception 'expected idempotent replay: %',r; end if;
 begin
 perform public.it_correct_trial_contract_dates_v1(t,c,a,'2026-01-01',s,e,'stale revision');
 raise exception 'expected stale revision denial';
 exception when others then if sqlerrm<>'trial_contract_conflict' then raise; end if; end;
 begin
 perform public.it_correct_trial_contract_dates_v1(t,c,'00000000-0000-0000-0000-000000000002',v,s,e,'wrong actor');
 raise exception 'expected actor denial';
 exception when others then if sqlerrm<>'trial_correction_forbidden' then raise; end if; end;
 r:=app.reconcile_subscription_billing_period_to_contract(c,a,'trial direct invocation');
 if r->>'reason'<>'trial_requires_atomic_date_correction' then raise exception 'paid guard failed'; end if;
 perform public.it_correct_trial_contract_dates_v1(t,c,a,v,s,now()-interval '1 day','expired evidence');
 if not exists(select 1 from public.tenant_subscription_runtime where tenant_id=t and lifecycle_status='expired' and access_locked) then raise exception 'expired runtime failed'; end if;
end $$;
reset role;
do $$
begin
 if exists(select 1 from public.tenant_data_lifecycle where first_package_started_at is not null or current_package_started_at is not null or subscription_expires_at is not null) then raise exception 'paid lifecycle mutation'; end if;
 if exists(select 1 from public.tenant_subscription_contracts where status<>'trial' or amount_per_cycle<>1500) then raise exception 'contract mutation'; end if;
 if (select count(*) from public.audit_logs)<>2 then raise exception 'audit count'; end if;
 if has_function_privilege('anon','public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text)','execute') or has_function_privilege('authenticated','public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text)','execute') then raise exception 'RPC privilege leak'; end if;
end $$;
insert into public.tenant_subscription_payment_requests values('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');
set role service_role;
do $$
declare v timestamptz;
begin
 select updated_at into v from public.tenant_subscription_contracts where id='30000000-0000-0000-0000-000000000001';
 begin
 perform public.it_correct_trial_contract_dates_v1('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',v,now()-interval '5 days',now()+interval '7 days','payment evidence exists');
 raise exception 'expected payment evidence denial';
 exception when others then if sqlerrm<>'trial_correction_requires_evidence_review' then raise; end if; end;
end $$;
reset role;
\echo IT237_TRIAL_RUNTIME_AND_PAID_EVIDENCE_GUARDS_PASS

-- Existing paid reconciliation may adjust service period, but not the
-- immutable settlement/receipt facts. Use a separate paid fixture.
insert into public.tenant_subscription_contracts select '30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','active',now()-interval '5 days',now()+interval '25 days','monthly',1500,'{}','2026-01-01';
insert into public.tenant_data_lifecycle(tenant_id,lifecycle_status,first_package_started_at,current_package_started_at,subscription_expires_at) values('10000000-0000-0000-0000-000000000002','active',now()-interval '5 days',now()-interval '5 days',now()+interval '25 days');
insert into public.tenant_billing_cycles(id,tenant_id,package_id,status,amount_paid,amount_due,period_start,period_end,created_at,metadata) values('50000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','paid',1500,1500,current_date-6,current_date+24,now(),'{}');
insert into public.tenant_subscription_settlements values('60000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000002',now(),1500,'fixture-bank-reference');
insert into public.tenant_subscription_receipts values('70000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000002',now(),'{"period_start":"2026-01-01","period_end":"2026-02-01"}','FIXTURE-001',1500);
create temporary table immutable_paid_before as select (select to_jsonb(s) from public.tenant_subscription_settlements s where s.id='60000000-0000-0000-0000-000000000002') settlement,(select to_jsonb(r) from public.tenant_subscription_receipts r where r.id='70000000-0000-0000-0000-000000000002') receipt;
set role service_role;
select app.reconcile_subscription_billing_period_to_contract('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','paid fixture period correction');
reset role;
do $$
begin
 if exists(select 1 from immutable_paid_before b where b.settlement is distinct from (select to_jsonb(s) from public.tenant_subscription_settlements s where s.id='60000000-0000-0000-0000-000000000002') or b.receipt is distinct from (select to_jsonb(r) from public.tenant_subscription_receipts r where r.id='70000000-0000-0000-0000-000000000002')) then raise exception 'immutable paid records mutated'; end if;
 if not exists(select 1 from public.tenant_subscription_receipt_annotations where receipt_id='70000000-0000-0000-0000-000000000002') then raise exception 'paid correction annotation missing'; end if;
end $$;
\echo IT237_PAID_SETTLEMENT_RECEIPT_IMMUTABILITY_PASS
-- Third tenant is used by two independent psql connections. This exercises
-- lock order and post-commit evidence recheck, not the full settlement RPC.
insert into public.tenants values('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001',true);
insert into public.tenant_subscription_contracts select '30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','trial',now()-interval '5 days',now()+interval '2 days','monthly',1500,'{}','2026-01-01';
insert into public.tenant_data_lifecycle(tenant_id,lifecycle_status,trial_started_at,trial_expires_at) values('10000000-0000-0000-0000-000000000003','trial',now()-interval '5 days',now()+interval '2 days');

-- Historical corruption: an unexpired trial has paid markers, an unpaid
-- cycle, an erroneous deletion review and retention before the trial end.
-- Generic correction must reject it atomically, not erase evidence.
insert into public.tenants values('10000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001',true);
insert into public.tenant_subscription_contracts select '30000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','trial',now()-interval '5 days',now()+interval '20 days','monthly',1500,'{}','2026-01-01';
insert into public.tenant_data_lifecycle(tenant_id,lifecycle_status,trial_started_at,trial_expires_at,first_package_started_at,current_package_started_at,subscription_expires_at,retention_until,archive_after)
values('10000000-0000-0000-0000-000000000004','expired',now()-interval '5 days',now()+interval '20 days',now()-interval '5 days',now()-interval '5 days',now()+interval '20 days',now()+interval '2 days',now()+interval '10 days');
insert into public.tenant_billing_cycles(id,tenant_id,package_id,status,amount_paid,amount_due,period_start,period_end,created_at,metadata)
values('50000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','open',0,1500,current_date+20,current_date+50,now(),'{"source":"tenant_contract_admin_correction"}');
insert into public.tenant_lifecycle_deletion_reviews values('10000000-0000-0000-0000-000000000004');
insert into public.it_tenant_deletion_review_queue values('10000000-0000-0000-0000-000000000004');
create temporary table historical_before as
select (select to_jsonb(c) from public.tenant_subscription_contracts c where c.id='30000000-0000-0000-0000-000000000004') contract,
(select to_jsonb(l) from public.tenant_data_lifecycle l where l.tenant_id='10000000-0000-0000-0000-000000000004') lifecycle,
(select to_jsonb(r) from public.tenant_subscription_runtime r where r.tenant_id='10000000-0000-0000-0000-000000000004') runtime,
(select to_jsonb(b) from public.tenant_billing_cycles b where b.id='50000000-0000-0000-0000-000000000004') cycle,
(select count(*) from public.audit_logs) audit_count;
set role service_role;
do $historical$
begin
  begin
    perform public.it_correct_trial_contract_dates_v1('10000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','2026-01-01',now()-interval '5 days',now()+interval '20 days','historical fixture');
    raise exception 'expected evidence review denial';
  exception when others then
    if sqlerrm<>'trial_correction_requires_evidence_review' then raise; end if;
  end;
end $historical$;
reset role;
do $historical_snapshot$
begin
 if exists(select 1 from historical_before h where
 h.contract is distinct from (select to_jsonb(c) from public.tenant_subscription_contracts c where c.id='30000000-0000-0000-0000-000000000004')
 or h.lifecycle is distinct from (select to_jsonb(l) from public.tenant_data_lifecycle l where l.tenant_id='10000000-0000-0000-0000-000000000004')
 or h.runtime is distinct from (select to_jsonb(r) from public.tenant_subscription_runtime r where r.tenant_id='10000000-0000-0000-0000-000000000004')
 or h.cycle is distinct from (select to_jsonb(b) from public.tenant_billing_cycles b where b.id='50000000-0000-0000-0000-000000000004')
 or h.audit_count<>(select count(*) from public.audit_logs)) then raise exception 'historical rejection mutated evidence'; end if;
 if not exists(select 1 from public.tenant_lifecycle_deletion_reviews where tenant_id='10000000-0000-0000-0000-000000000004') or not exists(select 1 from public.it_tenant_deletion_review_queue where tenant_id='10000000-0000-0000-0000-000000000004') then raise exception 'historical review evidence lost'; end if;
end $historical_snapshot$;
\echo IT237_HISTORICAL_CORRUPTION_FAIL_CLOSED_PASS
