-- Candidate only: NOT a registered migration. Install in isolated staging after review.
-- No real tenant IDs or existing records are changed by installing these objects.
create table public.it_scoped_custom_billing_tenants (
  tenant_id uuid primary key references public.tenants(id) on delete cascade
);
alter table public.it_scoped_custom_billing_tenants enable row level security;
revoke all on public.it_scoped_custom_billing_tenants from public, anon, authenticated, service_role;
grant select on public.it_scoped_custom_billing_tenants to service_role;

create function public.it_scoped_custom_payment_transition(
  p_tenant_id uuid, p_package_id uuid, p_expected_version bigint,
  p_request_id uuid, p_actor_id uuid, p_action text, p_billing_cycle text,
  p_request_type text, p_metadata jsonb
) returns uuid
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare
  t public.tenant_custom_package_terms%rowtype;
  r public.tenant_subscription_payment_requests%rowtype;
  amount numeric;
  snapshot jsonb;
  meta jsonb;
  contract_row public.tenant_subscription_contracts%rowtype;
  expected_request_type text;
begin
  -- Second gate: the owner must independently configure exactly two tenants.
  if (select count(*) from public.it_scoped_custom_billing_tenants) <> 2
    or not exists(select 1 from public.it_scoped_custom_billing_tenants s where s.tenant_id = p_tenant_id)
    or p_actor_id is null or p_request_id is null
    or p_expected_version is null or p_expected_version < 1
    or p_action is null or p_action not in ('prepare','approve')
    or p_billing_cycle is null or p_billing_cycle not in ('monthly','yearly')
    or jsonb_typeof(p_metadata) is distinct from 'object'
  then raise exception 'custom_payment_scope_or_input_invalid' using errcode='P0001'; end if;

  if not exists(select 1 from public.subscription_packages p where p.id=p_package_id
    and p.code='custom' and p.is_active and p.status='active') then
    raise exception 'custom_payment_package_invalid' using errcode='P0001';
  end if;

  -- Serialize with every UPDATE/INSERT of the per-tenant terms row.
  select * into t from public.tenant_custom_package_terms
    where tenant_id=p_tenant_id and package_id=p_package_id for update;
  if not found or t.version is distinct from p_expected_version
    or (p_action='prepare' and t.status not in ('approved','active'))
    or (p_action='approve' and t.status not in ('draft','approved','active'))
    or (t.proposed_billing_interval is not null and t.proposed_billing_interval<>p_billing_cycle)
  then raise exception 'custom_payment_terms_changed' using errcode='P0001'; end if;

  amount := case when p_billing_cycle='monthly'
    then round(t.monthly_price*(1-t.monthly_discount_percent/100),2)
    else round(t.yearly_price*(1-t.yearly_discount_percent/100),2) end;
  if amount is null or amount <= 0
    or p_metadata->>'expected_amount' is null
    or (p_metadata->>'expected_amount')::numeric is distinct from amount
  then raise exception 'custom_payment_amount_changed' using errcode='P0001'; end if;
  snapshot := jsonb_build_object(
    'terms_version',t.version,'proposed_billing_interval',t.proposed_billing_interval,
    'monthly_price',t.monthly_price,'yearly_price',t.yearly_price,
    'monthly_discount_percent',t.monthly_discount_percent,'yearly_discount_percent',t.yearly_discount_percent,
    'max_branches',t.max_branches,'max_devices',t.max_devices,'max_users',t.max_users,
    'retention_months',t.retention_months,'max_products',t.max_products,
    'monthly_bill_limit',t.monthly_bill_limit,'storage_limit_gb',t.storage_limit_gb,
    'feature_overrides',coalesce(t.feature_overrides,'{}'::jsonb)
  );
  meta := p_metadata || jsonb_build_object(
    'kind','payment_notice','source','it_custom_agreement','billing_interval',p_billing_cycle,
    'expected_amount',amount,'custom_terms_snapshot',snapshot,'custom_terms_version',t.version,
    'receipt_policy','issue_only_after_verified_settlement'
  );

  if p_action='prepare' then
    -- Contract read/type and open-request check are inside the same transaction.
    select * into contract_row from public.tenant_subscription_contracts
      where tenant_id=p_tenant_id order by created_at desc limit 1 for share;
    expected_request_type := case when not found then 'new_subscription'
      when contract_row.status='trial' then 'trial_conversion'
      when contract_row.package_id<>p_package_id then 'package_change' else 'renewal' end;
    if p_request_type is distinct from expected_request_type then
      raise exception 'custom_payment_contract_changed' using errcode='P0001';
    end if;
    if exists(select 1 from public.tenant_subscription_payment_requests
      where tenant_id=p_tenant_id and status in ('pending','under_review')) then
      raise exception 'custom_payment_open_request' using errcode='P0001';
    end if;
    insert into public.tenant_subscription_payment_requests
      (id,tenant_id,requested_package_id,request_type,amount_reported,currency,evidence_url,status,metadata)
      values(p_request_id,p_tenant_id,p_package_id,expected_request_type,null,'THB',null,'pending',
        meta || jsonb_build_object('created_by_it',p_actor_id));
  else
    select * into r from public.tenant_subscription_payment_requests
      where id=p_request_id and tenant_id=p_tenant_id and requested_package_id=p_package_id for update;
    if not found or r.status not in ('pending','under_review')
      or r.metadata->>'kind' is distinct from 'custom_quote_request'
      or r.evidence_url is not null or coalesce(r.amount_reported,0)<>0
      or exists(select 1 from public.tenant_subscription_settlements where payment_request_id=p_request_id)
    then raise exception 'custom_payment_request_changed' using errcode='P0001'; end if;
    -- Preserve newer unrelated request metadata; replace only the agreed payment fields.
    meta := r.metadata || jsonb_build_object(
      'kind','payment_notice','source','it_custom_agreement','billing_interval',p_billing_cycle,
      'expected_amount',amount,'custom_terms_snapshot',snapshot,'custom_terms_version',t.version,
      'custom_agreed_at',now(),'custom_agreed_by',p_actor_id,'receipt_policy','issue_only_after_verified_settlement',
      'note',coalesce(p_metadata->'note',r.metadata->'note','""'::jsonb)
    );
    update public.tenant_subscription_payment_requests set status='pending',amount_reported=null,
      evidence_url=null,reviewed_at=null,reviewed_by=null,review_note=null,metadata=meta,updated_at=now()
      where id=p_request_id and tenant_id=p_tenant_id;
    update public.tenant_custom_package_terms set status='approved',approved_by=p_actor_id,approved_at=now(),updated_at=now()
      where tenant_id=p_tenant_id and package_id=p_package_id and version=p_expected_version;
    if not found then raise exception 'custom_payment_terms_changed' using errcode='P0001'; end if;

    -- Preserve existing quote-approval side effects, scoped to this tenant; rollback together.
    update public.tenant_data_lifecycle set metadata=coalesce(metadata,'{}'::jsonb) ||
      jsonb_build_object('sales_retention_months',t.retention_months,'custom_terms_version',t.version),updated_at=now()
      where tenant_id=p_tenant_id;
    delete from public.tenant_feature_subscriptions f where f.tenant_id=p_tenant_id
      and f.branch_id is null and f.source='custom_contract'
      and not (coalesce(t.feature_overrides,'{}'::jsonb) ? f.feature_code);
    for meta in select jsonb_build_object('key',key,'value',value) from jsonb_each(coalesce(t.feature_overrides,'{}'::jsonb))
      where jsonb_typeof(value)='boolean'
    loop
      update public.tenant_feature_subscriptions set is_enabled=(meta->>'value')::boolean,
        source='custom_contract',updated_at=now()
        where tenant_id=p_tenant_id and branch_id is null and feature_code=meta->>'key';
      if not found then
        insert into public.tenant_feature_subscriptions(tenant_id,branch_id,feature_code,is_enabled,source)
          values(p_tenant_id,null,meta->>'key',(meta->>'value')::boolean,'custom_contract');
      end if;
    end loop;
  end if;
  return p_request_id;
end;
$$;
revoke all on function public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb) to service_role;
