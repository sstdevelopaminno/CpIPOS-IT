\set ON_ERROR_STOP on
-- Run AFTER it-trial-contract-correction-237-rehearsal.sql in its disposable DB.
-- Execute the existing, unmodified repository settlement function and patch.
-- This is an explicit-cycle first-payment fixture, not the complete production schema.
alter table public.tenants add column updated_at timestamptz,add column primary_owner_user_id uuid,add column code text,add column display_name text,add column name text,add column owner_name text,add column company_address text,add column contact_phone text,add column owner_phone text;
alter table public.users_profiles add column email text;
alter table public.tenant_subscription_contracts alter column id set default gen_random_uuid(),alter column updated_at set default now(),add column created_at timestamptz default now(),add column contract_type text,add column deployment_mode text,add column branch_limit int,add column terminal_limit_per_branch int,add column currency text,add column auto_renew boolean,add column max_branches int,add column max_devices int,add column max_users int;
alter table public.tenant_data_lifecycle add column metadata jsonb default '{}'::jsonb,add column grace_until timestamptz,add column payment_reviewed_at timestamptz,add column payment_reviewed_by uuid;
alter table public.tenant_subscription_payment_requests add column status text,add column metadata jsonb,add column requested_package_id uuid,add column currency text,add column request_type text,add column amount_reported numeric,add column reviewed_at timestamptz,add column reviewed_by uuid,add column review_note text,add column updated_at timestamptz;
alter table public.tenant_billing_cycles alter column id set default gen_random_uuid(),alter column created_at set default now();
alter table public.tenant_subscription_settlements alter column id set default gen_random_uuid(),alter column created_at set default now(),add column payment_request_id uuid unique,add column billing_interval text,add column currency text,add column bank_transaction_reference text unique,add column bank_received_at timestamptz,add column verified_by uuid,add column period_start date,add column period_end date,add column previous_expiry timestamptz,add column new_expiry timestamptz,add column metadata jsonb;
alter table public.tenant_subscription_receipts alter column id set default gen_random_uuid(),add column tenant_id uuid,add column settlement_id uuid unique,add column payment_request_id uuid unique,add column currency text,add column issuer_snapshot jsonb,add column customer_snapshot jsonb,add column payment_snapshot jsonb;
create table public.subscription_packages(id uuid primary key,is_active boolean,code text,name text,monthly_price numeric,yearly_price numeric,max_branches int,max_devices int,max_users int,retention_months int);
create table public.tenant_custom_package_terms(tenant_id uuid,package_id uuid,status text,approved_at timestamptz,version bigint,max_branches int,max_devices int,max_users int,yearly_price numeric,monthly_price numeric,retention_months int);
create table public.it_communication_settings(id text primary key,billing_legal_name_th text,billing_legal_name_en text,billing_registered_address text,billing_registration_no text,billing_email text,billing_vat_registered boolean);
create table public.tenant_subscription_approval_events(tenant_id uuid,payment_request_id uuid,action text,actor_id uuid,from_status text,to_status text,metadata jsonb);
create sequence public.subscription_receipt_number_seq;
-- Unexercised dependency deliberately raises, never simulates success.
create function public.subscription_billing_due_state(uuid) returns jsonb language plpgsql as $$begin raise exception 'fixture requires explicit cycle';end$$;
\i supabase/migrations/20261114083000_it_settle_overdue_support_required_paid_cycles.sql
\i supabase/migrations/20261129145415_preserve_same_package_sales_modes_on_settlement.sql
revoke all on function public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text) from public,anon,authenticated;
grant execute on function public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text) to service_role;
insert into public.subscription_packages values('20000000-0000-0000-0000-000000000001',true,'growth','Fixture package',1500,18000,1,2,3,12);
insert into public.it_communication_settings values('default','Fixture','Fixture','Fixture','Fixture','fixture@example.invalid',false);
insert into public.tenants(id,package_id,is_active) values('10000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000001',true);
insert into public.tenant_subscription_contracts(id,tenant_id,package_id,status,started_at,ended_at,billing_interval,amount_per_cycle,metadata,updated_at)
values('30000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000001','trial',now()-interval '5 days',now()+interval '2 days','monthly',1500,'{"sales_modes":{"retail_wholesale":true}}','2026-01-01');
insert into public.tenant_data_lifecycle(tenant_id,lifecycle_status,trial_started_at,trial_expires_at)
values('10000000-0000-0000-0000-000000000005','trial',now()-interval '5 days',now()+interval '2 days');
insert into public.tenant_billing_cycles(id,tenant_id,package_id,status,amount_paid,amount_due,period_start,period_end,metadata)
values('50000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000001','open',0,1500,current_date+2,current_date+32,'{}');
insert into public.tenant_subscription_payment_requests(id,tenant_id,status,requested_package_id,currency,request_type,amount_reported,metadata)
values('40000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000005','under_review','20000000-0000-0000-0000-000000000001','THB','trial_conversion',1500,'{"kind":"payment_notice","billing_interval":"monthly","expected_amount":"1500","billing_cycle_id":"50000000-0000-0000-0000-000000000005"}');
set role service_role;
do $wrong_amount$
begin
 begin
  perform public.settle_subscription_payment('40000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001','fixture-actual-rpc',now(),1499,'fixture');
  raise exception 'expected amount mismatch';
 exception when others then if sqlerrm<>'verified_amount_mismatch' then raise; end if; end;
end $wrong_amount$;
reset role;
-- The following concurrent workflow executes the real settlement RPC in one
-- connection and trial correction in another, then runs the final assertions.
\echo IT237_REAL_SETTLEMENT_RPC_FIXTURE_READY
