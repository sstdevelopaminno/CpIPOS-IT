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
