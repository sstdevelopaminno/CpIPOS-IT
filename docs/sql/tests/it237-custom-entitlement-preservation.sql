\set ON_ERROR_STOP on
-- Disposable only, after historical fixture. Load actual production-compatible trigger.
\i :p1_file
\i :p1_file
alter table public.subscription_packages add column quota_mode text default 'standard';
insert into public.subscription_packages(id,is_active,code,name,monthly_price,yearly_price,max_branches,max_devices,max_users,retention_months,quota_mode)
values('20000000-0000-0000-0000-000000000007',true,'custom','Synthetic CUSTOM',1500,18000,99,99,99,12,'custom');
insert into public.tenants(id,package_id,is_active) values('10000000-0000-0000-0000-000000000007','20000000-0000-0000-0000-000000000007',true);
insert into public.tenant_subscription_contracts(id,tenant_id,package_id,status,started_at,ended_at,billing_interval,amount_per_cycle,metadata,updated_at,branch_limit,terminal_limit_per_branch,max_branches,max_devices,max_users,currency)
values('30000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000007','20000000-0000-0000-0000-000000000007','trial',now()-interval '5 days',now()+interval '2 days','monthly',1500,'{"sales_modes":{"retail_wholesale":true}}','2026-01-01',4,8,4,8,12,'THB');
insert into public.tenant_data_lifecycle(tenant_id,lifecycle_status,trial_started_at,trial_expires_at,retention_until,archive_after)
values('10000000-0000-0000-0000-000000000007','expired',now()-interval '5 days',now()+interval '2 days',now()+interval '90 days',now()+interval '90 days');
\i supabase/migrations/20261021210000_custom_it_operational_provisioning_limits.sql
create trigger trg_apply_custom_contract_limits before insert or update of package_id,max_branches,max_devices,max_users,metadata on public.tenant_subscription_contracts for each row execute function app.apply_custom_contract_limits();
-- Prove the original risk with a rollback-only metadata write.
begin;
update public.tenant_subscription_contracts set metadata=metadata||'{"fixture_probe":true}' where id='30000000-0000-0000-0000-000000000007';
do $probe$
begin
 if not exists(select 1 from public.tenant_subscription_contracts where id='30000000-0000-0000-0000-000000000007' and max_branches=1 and max_devices=1 and max_users=1) then raise exception 'CUSTOM trigger did not reproduce risk'; end if;
end $probe$;
rollback;
create temporary table custom_before as select to_jsonb(c)-array['started_at','ended_at','updated_at'] snapshot from public.tenant_subscription_contracts c where id='30000000-0000-0000-0000-000000000007';
set role service_role;
select public.it_correct_trial_contract_dates_v1('10000000-0000-0000-0000-000000000007','30000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000003','2026-01-01',now()-interval '5 days',now()+interval '7 days','CUSTOM fixture correction');
reset role;
do $preserve$
begin
 if exists(select 1 from custom_before b cross join public.tenant_subscription_contracts c where c.id='30000000-0000-0000-0000-000000000007' and b.snapshot is distinct from (to_jsonb(c)-array['started_at','ended_at','updated_at'])) then raise exception 'CUSTOM contract snapshot changed'; end if;
end $preserve$;
-- Force a separate unexpected date trigger mutation to prove postcondition rollback.
create function app.it237_fixture_unexpected_date_mutation() returns trigger language plpgsql as $fixture$ begin new.max_users:=999;return new;end $fixture$;
create trigger it237_fixture_unexpected_date_mutation before update of ended_at on public.tenant_subscription_contracts for each row execute function app.it237_fixture_unexpected_date_mutation();
set role service_role;
do $deny$
declare v timestamptz;
begin
 select updated_at into v from public.tenant_subscription_contracts where id='30000000-0000-0000-0000-000000000007';
 begin
  perform public.it_correct_trial_contract_dates_v1('10000000-0000-0000-0000-000000000007','30000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000003',v,now()-interval '5 days',now()+interval '8 days','unexpected trigger fixture');
  raise exception 'expected entitlement mutation denial';
 exception when others then if sqlerrm<>'trial_contract_entitlement_mutation' then raise;end if;end;
end $deny$;
reset role;
drop trigger it237_fixture_unexpected_date_mutation on public.tenant_subscription_contracts;
do $check$
begin
 if not exists(select 1 from public.tenant_subscription_contracts where id='30000000-0000-0000-0000-000000000007' and max_users=12 and max_branches=4 and max_devices=8) then raise exception 'rollback failed'; end if;
 if (select count(*) from public.audit_logs where tenant_id='10000000-0000-0000-0000-000000000007' and action='trial_contract_dates_atomically_corrected')<>1 then raise exception 'audit count wrong';end if;
end $check$;
\echo IT237_CUSTOM_LIVE_TRIGGER_ENTITLEMENT_PRESERVATION_AND_ROLLBACK_PASS
