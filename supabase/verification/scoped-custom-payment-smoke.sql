\set ON_ERROR_STOP on
-- Disposable database only. These tables and UUIDs are synthetic fixtures.
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.tenants(id uuid primary key);
create table public.subscription_packages(id uuid primary key,code text,is_active boolean,status text);
create table public.tenant_custom_package_terms(
 tenant_id uuid primary key references public.tenants,package_id uuid,status text,version bigint,
 proposed_billing_interval text,monthly_price numeric,yearly_price numeric,monthly_discount_percent numeric,yearly_discount_percent numeric,
 max_branches int,max_devices int,max_users int,retention_months int,max_products int,monthly_bill_limit int,storage_limit_gb numeric,
 feature_overrides jsonb,approved_by uuid,approved_at timestamptz,updated_at timestamptz
);
create function public.fixture_touch_terms() returns trigger language plpgsql as $$ begin new.version:=old.version+1; return new; end $$;
create trigger fixture_touch_terms before update on public.tenant_custom_package_terms for each row execute function public.fixture_touch_terms();
create table public.tenant_subscription_contracts(tenant_id uuid,package_id uuid,status text,created_at timestamptz default now());
create table public.tenant_subscription_payment_requests(id uuid primary key,tenant_id uuid,requested_package_id uuid,request_type text,
 amount_reported numeric,currency text,evidence_url text,status text,metadata jsonb,reviewed_at timestamptz,reviewed_by uuid,review_note text,updated_at timestamptz);
create unique index fixture_open_request on public.tenant_subscription_payment_requests(tenant_id) where status in ('pending','under_review');
create table public.tenant_subscription_settlements(payment_request_id uuid);
create table public.tenant_data_lifecycle(tenant_id uuid primary key,metadata jsonb,updated_at timestamptz);
create table public.tenant_feature_subscriptions(tenant_id uuid,branch_id uuid,feature_code text,is_enabled boolean,source text,updated_at timestamptz);
grant select,insert,update,delete on all tables in schema public to service_role;
\ir scoped-custom-payment-candidate.sql

insert into public.tenants values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333');
insert into public.it_scoped_custom_billing_tenants values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.subscription_packages values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','custom',true,'active');
insert into public.tenant_custom_package_terms(tenant_id,package_id,status,version,proposed_billing_interval,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,retention_months,feature_overrides,approved_at)
select id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','approved',8,'monthly',case when id::text like '111%' then 5100 else 3700 end,0,0,0,1,1,2,12,'{}',now() from public.tenants;
insert into public.tenant_subscription_contracts(tenant_id,package_id,status)
select id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','trial' from public.tenants;
insert into public.tenant_data_lifecycle(tenant_id,metadata) select id,'{}' from public.tenants;

-- Each expected rejection must originate from the candidate, not a generic failure.
create function public.fixture_expect_rejection(tenant uuid, ver bigint, request uuid, action text, expected text, cost numeric)
returns void language plpgsql as $$
begin
  begin
    perform public.it_scoped_custom_payment_transition(tenant,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',ver,request,
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',action,'monthly','trial_conversion',jsonb_build_object('expected_amount',cost));
    raise exception 'fixture unexpectedly succeeded' using errcode='XX000';
  exception when others then
    if sqlerrm<>expected then raise; end if;
  end;
end $$;

create function public.fixture_expect_notice_lock(tenant uuid)
returns void language plpgsql as $$
begin
  begin
    update public.tenant_custom_package_terms set status='draft', monthly_price=monthly_price+1 where tenant_id=tenant;
    raise exception 'fixture unexpectedly edited a payable quote' using errcode='XX000';
  exception when others then
    if sqlerrm<>'custom_payment_terms_locked_by_notice' then raise; end if;
  end;
end $$;

-- Match the invariant enforced by existing settlement, without making a settlement.
-- Roll back each altered fixture to preserve the original version and terms.
set role service_role;
do $$
declare tenant uuid := '11111111-1111-4111-8111-111111111111';
        rid uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
begin
  begin
    update public.tenant_custom_package_terms set status='active' where tenant_id=tenant;
    perform public.fixture_expect_rejection(tenant,9,rid,'prepare','custom_payment_terms_changed',5100);
    raise exception 'fixture_rollback';
  exception when others then if sqlerrm<>'fixture_rollback' then raise; end if; end;
  begin
    update public.tenant_custom_package_terms set approved_at=null where tenant_id=tenant;
    perform public.fixture_expect_rejection(tenant,9,rid,'prepare','custom_payment_terms_changed',5100);
    raise exception 'fixture_rollback';
  exception when others then if sqlerrm<>'fixture_rollback' then raise; end if; end;
  begin
    update public.tenant_custom_package_terms set proposed_billing_interval=null where tenant_id=tenant;
    perform public.fixture_expect_rejection(tenant,9,rid,'prepare','custom_payment_terms_changed',5100);
    raise exception 'fixture_rollback';
  exception when others then if sqlerrm<>'fixture_rollback' then raise; end if; end;
  begin
    update public.tenant_custom_package_terms set monthly_discount_percent=10 where tenant_id=tenant;
    perform public.fixture_expect_rejection(tenant,9,rid,'prepare','custom_payment_settlement_incompatible',4590);
    raise exception 'fixture_rollback';
  exception when others then if sqlerrm<>'fixture_rollback' then raise; end if; end;
  begin
    update public.tenant_custom_package_terms set monthly_price=10000000.01 where tenant_id=tenant;
    perform public.fixture_expect_rejection(tenant,9,rid,'prepare','custom_payment_amount_changed',10000000.01);
    raise exception 'fixture_rollback';
  exception when others then if sqlerrm<>'fixture_rollback' then raise; end if; end;
  begin
    update public.tenant_custom_package_terms set monthly_price=10000000 where tenant_id=tenant;
    perform public.it_scoped_custom_payment_transition(tenant,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',9,rid,
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','prepare','monthly','trial_conversion','{"expected_amount":10000000}');
    raise exception 'fixture_rollback';
  exception when others then if sqlerrm<>'fixture_rollback' then raise; end if; end;
  begin
    update public.tenant_custom_package_terms set max_users=1000000 where tenant_id=tenant;
    perform public.fixture_expect_rejection(tenant,9,rid,'prepare','custom_payment_settlement_incompatible',5100);
    raise exception 'fixture_rollback';
  exception when others then if sqlerrm<>'fixture_rollback' then raise; end if; end;
end $$;
select public.fixture_expect_rejection('33333333-3333-4333-8333-333333333333',8,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','prepare','custom_payment_scope_or_input_invalid',3700);
select public.fixture_expect_rejection('11111111-1111-4111-8111-111111111111',7,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','prepare','custom_payment_terms_changed',5100);
select public.fixture_expect_rejection('11111111-1111-4111-8111-111111111111',8,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','prepare','custom_payment_amount_changed',1);
select public.it_scoped_custom_payment_transition('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',8,
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','prepare','monthly','trial_conversion','{"expected_amount":5100}');
select public.fixture_expect_rejection('11111111-1111-4111-8111-111111111111',8,'dddddddd-dddd-4ddd-8ddd-dddddddddddd','prepare','custom_payment_open_request',5100);
select public.fixture_expect_notice_lock('11111111-1111-4111-8111-111111111111');
-- An unrelated tenant's terms remain mutable even with an open notice.
insert into public.tenant_subscription_payment_requests(id,tenant_id,requested_package_id,request_type,status,metadata)
values('ffffffff-ffff-4fff-8fff-ffffffffffff','33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','renewal','pending','{"kind":"payment_notice"}');
update public.tenant_custom_package_terms set status='draft' where tenant_id='33333333-3333-4333-8333-333333333333';
delete from public.tenant_subscription_payment_requests where id='ffffffff-ffff-4fff-8fff-ffffffffffff';
reset role;
insert into public.tenant_subscription_payment_requests(id,tenant_id,requested_package_id,request_type,status,metadata,evidence_url)
values('dddddddd-dddd-4ddd-8ddd-dddddddddddd','22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','trial_conversion','pending','{"kind":"custom_quote_request"}','fixture-evidence');
set role service_role;
select public.fixture_expect_rejection('22222222-2222-4222-8222-222222222222',8,'dddddddd-dddd-4ddd-8ddd-dddddddddddd','approve','custom_payment_request_changed',3700);
reset role;
update public.tenant_subscription_payment_requests set evidence_url=null where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
update public.tenant_custom_package_terms set status='draft',monthly_price=3800 where tenant_id='22222222-2222-4222-8222-222222222222';
set role service_role;
select public.fixture_expect_rejection('22222222-2222-4222-8222-222222222222',8,'dddddddd-dddd-4ddd-8ddd-dddddddddddd','approve','custom_payment_terms_changed',3700);
select public.it_scoped_custom_payment_transition('22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',9,
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','approve','monthly',null,'{"expected_amount":3800}');
select public.fixture_expect_notice_lock('22222222-2222-4222-8222-222222222222');
reset role;
do $$ begin
  -- Mirror the relevant actual settlement preconditions for both notices.
  if exists(select 1 from public.tenant_subscription_payment_requests r
    join public.tenant_custom_package_terms t on t.tenant_id=r.tenant_id
    where t.status <> 'approved' or t.approved_at is null
      or t.version not in ((r.metadata->'custom_terms_snapshot'->>'terms_version')::bigint,(r.metadata->'custom_terms_snapshot'->>'terms_version')::bigint+1)
      or r.metadata->'custom_terms_snapshot'->>'proposed_billing_interval' is distinct from r.metadata->>'billing_interval'
      or (r.metadata->>'expected_amount')::numeric is distinct from t.monthly_price)
  then raise exception 'fixture notice not settlement-compatible'; end if;
  if (select count(*) from public.tenant_subscription_payment_requests where status='pending')<>2 then raise exception 'request count'; end if;
  if (select metadata->>'expected_amount' from public.tenant_subscription_payment_requests where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')::numeric<>5100 then raise exception 'tenant A amount'; end if;
  if (select metadata->>'expected_amount' from public.tenant_subscription_payment_requests where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd')::numeric<>3800 then raise exception 'tenant B amount'; end if;
  if (select version from public.tenant_custom_package_terms where tenant_id='22222222-2222-4222-8222-222222222222')<>10 then raise exception 'approval version'; end if;
  if exists(select 1 from public.tenant_subscription_contracts where status<>'trial') or exists(select 1 from public.tenant_subscription_settlements) then raise exception 'unexpected settlement or contract write'; end if;
  if has_function_privilege('anon','public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)','EXECUTE') then raise exception 'unsafe grants'; end if;
end $$;
