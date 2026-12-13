\set ON_ERROR_STOP on
-- Run only after the original disposable rehearsal, including real settlement.
\i :p2_file
\i :p2_file
insert into public.users_profiles(id,platform_role,is_active,archived_at) values
('00000000-0000-0000-0000-000000000003','it_support',true,null),
('00000000-0000-0000-0000-000000000004','it_support',false,null),
('00000000-0000-0000-0000-000000000005','it_support',true,now());
insert into public.tenants(id,package_id,is_active) values('10000000-0000-0000-0000-000000000006','20000000-0000-0000-0000-000000000001',true);
insert into public.tenant_subscription_contracts(id,tenant_id,package_id,status,started_at,ended_at,billing_interval,amount_per_cycle,metadata,updated_at)
values('30000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000006','20000000-0000-0000-0000-000000000001','trial',now()-interval '5 days',now()+interval '2 days','monthly',1500,'{}','2026-01-01');
insert into public.tenant_data_lifecycle(tenant_id,lifecycle_status,trial_started_at,trial_expires_at,retention_until,archive_after) values('10000000-0000-0000-0000-000000000006','expired',now()-interval '5 days',now()+interval '2 days',now()+interval '90 days',now()+interval '90 days');
set role service_role;
do $test$
declare t uuid:='10000000-0000-0000-0000-000000000006'; c uuid:='30000000-0000-0000-0000-000000000006'; s timestamptz:=now()-interval '5 days'; e timestamptz:=now()+interval '7 days'; a uuid; r jsonb;
begin
 foreach a in array array['00000000-0000-0000-0000-000000000002'::uuid,'00000000-0000-0000-0000-000000000004'::uuid,'00000000-0000-0000-0000-000000000005'::uuid] loop
  begin
   perform public.it_correct_trial_contract_dates_v1(t,c,a,'2026-01-01',s,e,'denied fixture');
   raise exception 'expected actor denial';
  exception when others then if sqlerrm<>'trial_correction_forbidden' then raise; end if; end;
 end loop;
 r:=public.it_correct_trial_contract_dates_v1(t,c,'00000000-0000-0000-0000-000000000003','2026-01-01',s,e,'support correction');
 if r->>'lifecycle_status' is distinct from 'trial' then raise exception 'support parity failure: %',r; end if;
end $test$;
reset role;
do $check$
begin
 if not exists(select 1 from public.audit_logs where tenant_id='10000000-0000-0000-0000-000000000006' and actor_role='it_support' and role='it_support' and actor_user_id='00000000-0000-0000-0000-000000000003') then raise exception 'support audit attribution failure'; end if;
 if exists(select 1 from public.tenant_subscription_settlements where tenant_id='10000000-0000-0000-0000-000000000006') or exists(select 1 from public.tenant_subscription_contracts where tenant_id='10000000-0000-0000-0000-000000000006' and (status<>'trial' or amount_per_cycle<>1500)) then raise exception 'support financial mutation'; end if;
 if has_function_privilege('anon','public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text)','execute') or has_function_privilege('authenticated','public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text)','execute') then raise exception 'RPC privilege leak'; end if;
end $check$;
\echo IT237_IT_SUPPORT_ROLE_PARITY_AUDIT_AND_DENIAL_PASS
