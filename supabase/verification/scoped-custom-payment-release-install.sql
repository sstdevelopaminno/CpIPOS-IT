-- RELEASE REHEARSAL ONLY. Not a registered migration or Production approval.
-- Exact reviewed candidate input 884bd606e6b3aae1db8a55f39bf3ac5e4c038580.
-- Leaves scope empty. NEVER insert live tenant IDs in this transaction.
-- Run only in disposable CI / isolated staging until all existing gates pass.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
LOCK TABLE public.tenant_custom_package_terms IN SHARE ROW EXCLUSIVE MODE NOWAIT;
DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM (VALUES
      ('app.refresh_subscription_billing_lifecycle(timestamptz)','005d50c03eb4249aa7182bebe7db3019'),
      ('app.ensure_tenant_subscription_billing_cycle(uuid,timestamptz)','55ae8ac9d82111d1171793161a61ef79'),
      ('app.subscription_billing_due_state(uuid,timestamptz)','2af1f6a16872c9eca81ca02abcd1e991'),
      ('public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text)','84bf98bf0d9e0bd76843b38a2beb4941')
    ) AS expected(signature,fingerprint)
    WHERE md5(rtrim(pg_get_functiondef(to_regprocedure(signature)), E';\n\r')) IS DISTINCT FROM fingerprint)
  THEN RAISE EXCEPTION 'install_preflight: original or patched function definition drift'; END IF;
END
$guard$;
DO $guard$
BEGIN
  IF to_regclass('public.it_scoped_custom_billing_tenants') IS NOT NULL
     OR EXISTS (SELECT 1 FROM (VALUES ('public.it_scoped_custom_terms_guard()'), ('public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)'), ('app.it_scoped_custom_first_notice(uuid,timestamptz)'), ('app.it_scoped_custom_billing_enabled(uuid)'), ('app.it_scoped_custom_renewal_notice(uuid,uuid,timestamptz)')) o(signature) WHERE to_regprocedure(signature) IS NOT NULL)
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.tenant_custom_package_terms'::regclass AND tgname='it_scoped_custom_terms_guard')
  THEN RAISE EXCEPTION 'scoped release objects unexpectedly present'; END IF;
END
$guard$;
CREATE TEMP TABLE cpi_scoped_release_acl ON COMMIT DROP AS
SELECT p.oid, p.proowner, p.proacl, p.prosecdef, p.proconfig FROM pg_proc p
WHERE p.oid IN ('app.refresh_subscription_billing_lifecycle(timestamptz)'::regprocedure, 'app.ensure_tenant_subscription_billing_cycle(uuid,timestamptz)'::regprocedure, 'app.subscription_billing_due_state(uuid,timestamptz)'::regprocedure, 'public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text)'::regprocedure);
-- BEGIN EXACT CANDIDATE: supabase/verification/scoped-custom-payment-candidate.sql
-- Candidate only: NOT a registered migration. Install in isolated staging after review.
-- No real tenant IDs or existing records are changed by installing these objects.
create table public.it_scoped_custom_billing_tenants (
  tenant_id uuid primary key references public.tenants(id) on delete cascade
);
alter table public.it_scoped_custom_billing_tenants enable row level security;
revoke all on public.it_scoped_custom_billing_tenants from public, anon, authenticated, service_role;
grant select on public.it_scoped_custom_billing_tenants to service_role;

-- Existing terms and payment-request tables grant writes only to service_role.
-- INVOKER + fixed search path avoids an RLS bypass. The UPDATE row lock is
-- acquired before this VOLATILE trigger checks open notices in a fresh snapshot.
create function public.it_scoped_custom_terms_guard()
returns trigger language plpgsql volatile security invoker set search_path = pg_catalog, public
as $$
declare prior_tenant uuid;
begin
  if TG_OP='UPDATE' then prior_tenant := old.tenant_id; end if;
  if exists (
    select 1 from public.it_scoped_custom_billing_tenants s
    join public.tenant_subscription_payment_requests r on r.tenant_id=s.tenant_id
    join public.subscription_packages p on p.id=r.requested_package_id and p.code='custom'
    where (s.tenant_id=new.tenant_id or s.tenant_id=prior_tenant)
      and r.status in ('pending','under_review') and r.metadata->>'kind'='payment_notice'
  ) then raise exception 'custom_payment_terms_locked_by_notice' using errcode='P0001'; end if;
  return new;
end;
$$;
revoke all on function public.it_scoped_custom_terms_guard() from public, anon, authenticated;
grant execute on function public.it_scoped_custom_terms_guard() to service_role;
create trigger it_scoped_custom_terms_guard before insert or update on public.tenant_custom_package_terms
  for each row execute function public.it_scoped_custom_terms_guard();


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
    or (p_action='prepare' and (t.status is distinct from 'approved' or t.approved_at is null))
    or (p_action='approve' and (t.status is null or t.status not in ('draft','approved','active')))
    or t.proposed_billing_interval is distinct from p_billing_cycle
  then raise exception 'custom_payment_terms_changed' using errcode='P0001'; end if;

  -- Authoritative existing settlement accepts only undiscounted approved price,
  -- exact proposed cycle and positive approved limits <= 999999.
  if (case when p_billing_cycle='monthly' then t.monthly_discount_percent else t.yearly_discount_percent end) is distinct from 0
    or t.max_branches is null or t.max_branches not between 1 and 999999
    or t.max_devices is null or t.max_devices not between 1 and 999999
    or t.max_users is null or t.max_users not between 1 and 999999
  then raise exception 'custom_payment_settlement_incompatible' using errcode='P0001'; end if;
  amount := case when p_billing_cycle='monthly' then t.monthly_price else t.yearly_price end;
  if amount is null or amount <= 0 or amount > 10000000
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
    -- Approve locked terms before converting the locked quote to a notice, so
    -- the guard permits this atomic approval but freezes all subsequent edits.
    update public.tenant_custom_package_terms set status='approved',approved_by=p_actor_id,approved_at=now(),updated_at=now()
      where tenant_id=p_tenant_id and package_id=p_package_id and version=p_expected_version;
    if not found then raise exception 'custom_payment_terms_changed' using errcode='P0001'; end if;
    update public.tenant_subscription_payment_requests set status='pending',amount_reported=null,
      evidence_url=null,reviewed_at=null,reviewed_by=null,review_note=null,metadata=meta,updated_at=now()
      where id=p_request_id and tenant_id=p_tenant_id;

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
-- END EXACT CANDIDATE: supabase/verification/scoped-custom-payment-candidate.sql

-- BEGIN EXACT CANDIDATE: supabase/verification/scoped-custom-payment-auto-candidate.sql
-- Candidate only; install after scoped-custom-payment-candidate.sql in isolated verification.
-- No new cron, no POS RPC change, no contract/access/settlement/receipt writes.
-- Expired trials locked solely by the existing trial-expired policy may still
-- receive a notice in their allowed payment window; the notice never unlocks POS.
-- The existing billing refresh opens one first-trial payment notice only for the two
-- independently scoped tenants, then existing verified settlement and normal billing take over.
CREATE FUNCTION app.it_scoped_custom_first_notice(p_tenant_id uuid, p_as_of timestamptz)
RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, app
AS $auto$
DECLARE
  t public.tenant_custom_package_terms%rowtype;
  c public.tenant_subscription_contracts%rowtype;
  l public.tenant_data_lifecycle%rowtype;
  p public.subscription_packages%rowtype;
  v_due timestamptz;
  v_period date;
  v_amount numeric;
  v_inserted uuid;
BEGIN
  IF p_as_of IS NULL OR (SELECT count(*) FROM public.it_scoped_custom_billing_tenants) <> 2
     OR NOT EXISTS (SELECT 1 FROM public.it_scoped_custom_billing_tenants s WHERE s.tenant_id=p_tenant_id)
     OR NOT EXISTS (SELECT 1 FROM public.tenants n WHERE n.id=p_tenant_id AND n.is_active)
  THEN RETURN false; END IF;

  -- Same row lock and settlement-compatible terms as the reviewed manual path.
  SELECT * INTO t FROM public.tenant_custom_package_terms
  WHERE tenant_id=p_tenant_id FOR UPDATE;
  IF NOT FOUND OR t.status IS DISTINCT FROM 'approved' OR t.approved_at IS NULL
     OR t.version IS NULL OR t.version<1
     OR t.proposed_billing_interval IS DISTINCT FROM 'monthly'
     OR t.monthly_discount_percent IS DISTINCT FROM 0
     OR t.max_branches IS NULL OR t.max_branches NOT BETWEEN 1 AND 999999
     OR t.max_devices IS NULL OR t.max_devices NOT BETWEEN 1 AND 999999
     OR t.max_users IS NULL OR t.max_users NOT BETWEEN 1 AND 999999
  THEN RETURN false; END IF;
  v_amount:=t.monthly_price;
  IF v_amount IS NULL OR v_amount<=0 OR v_amount>10000000
     OR v_amount IS DISTINCT FROM round(v_amount,2)
  THEN RETURN false; END IF;

  SELECT * INTO c FROM public.tenant_subscription_contracts
  WHERE tenant_id=p_tenant_id ORDER BY created_at DESC,id DESC LIMIT 1 FOR SHARE;
  IF NOT FOUND OR c.status IS DISTINCT FROM 'trial'
     OR c.package_id IS DISTINCT FROM t.package_id OR c.billing_interval IS DISTINCT FROM 'monthly'
     OR c.auto_renew IS DISTINCT FROM true OR c.amount_per_cycle IS DISTINCT FROM 0
  THEN RETURN false; END IF;
  SELECT * INTO p FROM public.subscription_packages
  WHERE id=c.package_id AND code='custom' AND is_active AND status='active';
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO l FROM public.tenant_data_lifecycle WHERE tenant_id=p_tenant_id;
  IF NOT FOUND OR l.lifecycle_status IS NULL OR l.lifecycle_status NOT IN ('trial','expired')
     OR NOT coalesce((
       (l.access_locked IS FALSE AND l.lock_reason IS NULL)
       OR (l.lifecycle_status='expired' AND l.access_locked IS TRUE
           AND l.lock_reason='trial_expired' AND l.trial_expires_at IS NOT NULL
           AND l.trial_expires_at<=p_as_of)
     ),false)
     OR l.data_home IS DISTINCT FROM 'primary' OR l.migration_status IS DISTINCT FROM 'idle'
     OR coalesce(l.metadata->>'quota_exempt','false')='true'
     OR coalesce(l.metadata->>'prepaid_activation_state','')='pending_trial_completion'
  THEN RETURN false; END IF;
  v_due:=coalesce(l.trial_expires_at,c.ended_at);
  IF v_due IS NULL OR p_as_of>=v_due+interval '2 months'
     OR (v_due AT TIME ZONE 'Asia/Bangkok')::date-(p_as_of AT TIME ZONE 'Asia/Bangkok')::date>7
  THEN RETURN false; END IF;
  v_period:=(v_due AT TIME ZONE 'Asia/Bangkok')::date;

  -- One first notice, never re-open a rejected/cancelled decision. If a manual
  -- notice was already issued, reuse it operationally; do not add another record.
  IF EXISTS (SELECT 1 FROM public.tenant_subscription_settlements s WHERE s.tenant_id=p_tenant_id)
     OR EXISTS (SELECT 1 FROM public.tenant_billing_cycles b WHERE b.tenant_id=p_tenant_id)
     OR EXISTS (SELECT 1 FROM public.tenant_subscription_payment_requests r
                WHERE r.tenant_id=p_tenant_id AND
                  (r.status IN ('pending','under_review') OR
                   (r.request_type='trial_conversion' AND r.created_at>=c.created_at)))
  THEN RETURN false; END IF;

  INSERT INTO public.tenant_subscription_payment_requests
    (id,tenant_id,requested_package_id,request_type,amount_reported,currency,evidence_url,status,metadata)
  VALUES (gen_random_uuid(),p_tenant_id,p.id,'trial_conversion',NULL,'THB',NULL,'pending',
    jsonb_build_object(
      'kind','payment_notice','source','it_custom_agreement','billing_interval','monthly',
      'expected_amount',v_amount,'custom_terms_version',t.version,
      'custom_terms_snapshot',jsonb_build_object(
        'terms_version',t.version,'proposed_billing_interval',t.proposed_billing_interval,
        'monthly_price',t.monthly_price,'yearly_price',t.yearly_price,
        'monthly_discount_percent',t.monthly_discount_percent,'yearly_discount_percent',t.yearly_discount_percent,
        'max_branches',t.max_branches,'max_devices',t.max_devices,'max_users',t.max_users,
        'retention_months',t.retention_months,'max_products',t.max_products,
        'monthly_bill_limit',t.monthly_bill_limit,'storage_limit_gb',t.storage_limit_gb,
        'feature_overrides',coalesce(t.feature_overrides,'{}'::jsonb)),
      'receipt_policy','issue_only_after_verified_settlement',
      'automatic_first_notice',true,'automatic_period_start',v_period,
      'scheduled_at',p_as_of,'contract_id',c.id))
  ON CONFLICT (tenant_id) WHERE status IN ('pending','under_review') DO NOTHING
  RETURNING id INTO v_inserted;
  RETURN v_inserted IS NOT NULL;
END;
$auto$;
-- Internal scheduler only. No additional authenticated or service-role RPC grant.
REVOKE ALL ON FUNCTION app.it_scoped_custom_first_notice(uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- Existing refresh is the only hook; do not change ensure/due-state or POS callers.
-- Fail installation on unexpected baseline drift; isolate errors from the original
-- lifecycle loop so a billing notice cannot stop the existing POS-access refresh.
DO $patch$
DECLARE
  v_definition text:=pg_get_functiondef('app.refresh_subscription_billing_lifecycle(timestamptz)'::regprocedure);
  v_old constant text:=$old$    v_result:=app.ensure_tenant_subscription_billing_cycle(v_row.id,p_as_of);
    if coalesce((v_result->>'created')::boolean,false) then$old$;
  v_new constant text:=$new$    v_result:=app.ensure_tenant_subscription_billing_cycle(v_row.id,p_as_of);
    if v_result->>'reason'='amount_missing' then
      begin
        perform app.it_scoped_custom_first_notice(v_row.id,p_as_of);
      exception when others then
        raise warning 'scoped CUSTOM first notice skipped (SQLSTATE %)', SQLSTATE;
      end;
    end if;
    if coalesce((v_result->>'created')::boolean,false) then$new$;
BEGIN
  IF v_definition IS NULL OR strpos(v_definition,v_old)=0
     OR strpos(v_definition,'it_scoped_custom_first_notice')>0
     OR (length(v_definition)-length(replace(v_definition,v_old,'')))<>length(v_old)
  THEN RAISE EXCEPTION 'scoped_custom_auto_scheduler_baseline_drift'; END IF;
  EXECUTE replace(v_definition,v_old,v_new);
END
$patch$;
-- END EXACT CANDIDATE: supabase/verification/scoped-custom-payment-auto-candidate.sql

-- BEGIN EXACT CANDIDATE: supabase/verification/scoped-custom-payment-recurring-candidate.sql
-- Verification candidate only; apply after scoped-custom-payment-auto-candidate.sql.
-- Scope: the same two approved monthly CUSTOM tenants. No standalone migration,
-- production activation, new schedule, POS sales/stock writes, or direct client grant.
CREATE FUNCTION app.it_scoped_custom_billing_enabled(p_tenant_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, app
AS $scope$
  SELECT (SELECT count(*) FROM public.it_scoped_custom_billing_tenants)=2
    AND EXISTS (SELECT 1 FROM public.it_scoped_custom_billing_tenants s WHERE s.tenant_id=p_tenant_id);
$scope$;
REVOKE ALL ON FUNCTION app.it_scoped_custom_billing_enabled(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Existing scheduler already created/locked the billing cycle. Freeze the approved
-- CUSTOM quote on the existing pending request path, rather than let checkout fall
-- back to the generic catalog. NOWAIT avoids blocking a concurrent IT/settlement
-- action while the scheduler holds its cycle lock. A later run can retry safely.
CREATE FUNCTION app.it_scoped_custom_renewal_notice(p_tenant_id uuid,p_cycle_id uuid,p_as_of timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, app
AS $renew$
DECLARE
  t public.tenant_custom_package_terms%rowtype;
  c public.tenant_subscription_contracts%rowtype;
  l public.tenant_data_lifecycle%rowtype;
  b public.tenant_billing_cycles%rowtype;
  v_inserted uuid;
BEGIN
  IF p_cycle_id IS NULL OR p_as_of IS NULL OR NOT app.it_scoped_custom_billing_enabled(p_tenant_id)
     OR NOT EXISTS(SELECT 1 FROM public.tenants n WHERE n.id=p_tenant_id AND n.is_active)
  THEN RETURN false; END IF;
  BEGIN
    SELECT * INTO t FROM public.tenant_custom_package_terms WHERE tenant_id=p_tenant_id FOR UPDATE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN RETURN false;
  END;
  IF t.tenant_id IS NULL OR t.status IS DISTINCT FROM 'approved' OR t.approved_at IS NULL
     OR t.version IS NULL OR t.version<1 OR t.proposed_billing_interval IS DISTINCT FROM 'monthly'
     OR t.monthly_discount_percent IS DISTINCT FROM 0 OR t.monthly_price IS NULL OR t.monthly_price<=0
     OR t.monthly_price>10000000 OR t.monthly_price IS DISTINCT FROM round(t.monthly_price,2)
     OR t.max_branches IS NULL OR t.max_branches NOT BETWEEN 1 AND 999999
     OR t.max_devices IS NULL OR t.max_devices NOT BETWEEN 1 AND 999999
     OR t.max_users IS NULL OR t.max_users NOT BETWEEN 1 AND 999999
  THEN RETURN false; END IF;

  SELECT * INTO c FROM public.tenant_subscription_contracts
  WHERE tenant_id=p_tenant_id ORDER BY created_at DESC,id DESC LIMIT 1;
  IF c.id IS NULL OR c.status IS NULL OR c.status NOT IN ('active','expired')
     OR c.package_id IS DISTINCT FROM t.package_id OR c.billing_interval IS DISTINCT FROM 'monthly'
     OR c.auto_renew IS DISTINCT FROM true OR c.amount_per_cycle IS DISTINCT FROM t.monthly_price
     OR NOT EXISTS (SELECT 1 FROM public.subscription_packages p WHERE p.id=c.package_id
       AND p.code='custom' AND p.is_active AND p.status='active')
  THEN RETURN false; END IF;
  SELECT * INTO l FROM public.tenant_data_lifecycle WHERE tenant_id=p_tenant_id;
  IF l.tenant_id IS NULL OR l.lifecycle_status IS NULL OR l.lifecycle_status NOT IN ('active','grace','expired')
     OR l.access_locked IS DISTINCT FROM false
     OR coalesce(l.lock_reason,'') NOT IN ('','subscription_payment_grace')
     OR l.data_home IS DISTINCT FROM 'primary' OR l.migration_status IS NULL OR l.migration_status NOT IN ('idle','complete')
     OR coalesce(l.metadata->>'quota_exempt','false')='true'
     OR coalesce(l.metadata->>'prepaid_activation_state','')='pending_trial_completion'
  THEN RETURN false; END IF;

  SELECT * INTO b FROM public.tenant_billing_cycles WHERE id=p_cycle_id AND tenant_id=p_tenant_id;
  IF b.id IS NULL OR b.package_id IS DISTINCT FROM c.package_id
     OR b.status IS NULL OR b.status NOT IN ('open','due','overdue')
     OR b.amount_due IS DISTINCT FROM t.monthly_price OR coalesce(b.amount_paid,0)<>0
     OR b.period_start IS NULL OR b.period_end IS NULL OR b.period_end<=b.period_start
     OR b.period_start-(p_as_of AT TIME ZONE 'Asia/Bangkok')::date>7
     OR p_as_of >= ((b.period_start::timestamp AT TIME ZONE 'Asia/Bangkok')+interval '2 months')
     OR EXISTS(SELECT 1 FROM public.tenant_subscription_settlements s WHERE s.billing_cycle_id=b.id)
     OR NOT EXISTS(SELECT 1 FROM public.tenant_subscription_settlements s WHERE s.tenant_id=p_tenant_id)
     OR EXISTS(SELECT 1 FROM public.tenant_subscription_payment_requests r WHERE r.tenant_id=p_tenant_id
       AND (r.status IN ('pending','under_review') OR r.metadata->>'billing_cycle_id'=b.id::text
         OR (r.request_type='renewal' AND r.requested_package_id=b.package_id
           AND coalesce(r.metadata->>'billing_cycle_id','')=''
           AND (r.created_at AT TIME ZONE 'Asia/Bangkok')::date>=b.period_start-7
           AND (r.created_at AT TIME ZONE 'Asia/Bangkok')::date<b.period_end)))
  THEN RETURN false; END IF;

  INSERT INTO public.tenant_subscription_payment_requests
    (id,tenant_id,requested_package_id,request_type,amount_reported,currency,evidence_url,status,metadata)
  VALUES(gen_random_uuid(),p_tenant_id,c.package_id,'renewal',NULL,'THB',NULL,'pending',
    jsonb_build_object('kind','payment_notice','source','it_custom_agreement','billing_interval','monthly',
      'expected_amount',b.amount_due,'billing_cycle_id',b.id,'custom_terms_version',t.version,
      'custom_terms_snapshot',jsonb_build_object(
        'terms_version',t.version,'proposed_billing_interval',t.proposed_billing_interval,
        'monthly_price',t.monthly_price,'yearly_price',t.yearly_price,
        'monthly_discount_percent',t.monthly_discount_percent,'yearly_discount_percent',t.yearly_discount_percent,
        'max_branches',t.max_branches,'max_devices',t.max_devices,'max_users',t.max_users,
        'retention_months',t.retention_months,'max_products',t.max_products,
        'monthly_bill_limit',t.monthly_bill_limit,'storage_limit_gb',t.storage_limit_gb,
        'feature_overrides',coalesce(t.feature_overrides,'{}'::jsonb)),
      'receipt_policy','issue_only_after_verified_settlement','automatic_renewal_notice',true,
      'automatic_period_start',b.period_start,'scheduled_at',p_as_of,'contract_id',c.id))
  ON CONFLICT (tenant_id) WHERE status IN ('pending','under_review') DO NOTHING
  RETURNING id INTO v_inserted;
  RETURN v_inserted IS NOT NULL;
END;
$renew$;
REVOKE ALL ON FUNCTION app.it_scoped_custom_renewal_notice(uuid,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- Each exact anchor must occur once. Preserve existing function ownership, grants,
-- signatures and non-scoped behavior; do not change the scheduler outside the two tenants.
DO $patch$
DECLARE
  v_def text;
  v_old text;
  v_new text;
BEGIN
  v_def:=pg_get_functiondef('app.refresh_subscription_billing_lifecycle(timestamptz)'::regprocedure);
  v_old:=$old$    if coalesce((v_result->>'created')::boolean,false) then
      v_opened:=v_opened+1;$old$;
  v_new:=$new$    if coalesce((v_result->>'created')::boolean,false) then
      if app.it_scoped_custom_billing_enabled(v_row.id) and v_result->>'billing_cycle_id' is not null then
        begin
          perform app.it_scoped_custom_renewal_notice(v_row.id,(v_result->>'billing_cycle_id')::uuid,p_as_of);
        exception when others then
          raise warning 'scoped CUSTOM renewal notice skipped (SQLSTATE %)', SQLSTATE;
        end;
      end if;
      v_opened:=v_opened+1;$new$;
  IF v_def IS NULL OR (length(v_def)-length(replace(v_def,v_old,'')))<>length(v_old)
    OR strpos(v_def,'it_scoped_custom_renewal_notice')>0
  THEN RAISE EXCEPTION 'custom_renewal_scheduler_drift'; END IF;
  EXECUTE replace(v_def,v_old,v_new);

  v_def:=pg_get_functiondef('app.ensure_tenant_subscription_billing_cycle(uuid,timestamptz)'::regprocedure);
  v_old:=$old$  v_interval:=case when v_contract.billing_interval='yearly' then 'yearly' else 'monthly' end;$old$;
  v_new:=$new$  if v_package.code='custom' and app.it_scoped_custom_billing_enabled(p_tenant_id)
     and v_contract.auto_renew is distinct from true then
    return jsonb_build_object('created',false,'reason','custom_auto_disabled');
  end if;
  v_interval:=case when v_contract.billing_interval='yearly' then 'yearly' else 'monthly' end;$new$;
  IF v_def IS NULL OR (length(v_def)-length(replace(v_def,v_old,'')))<>length(v_old)
    OR strpos(v_def,'custom_auto_disabled')>0
  THEN RAISE EXCEPTION 'custom_renewal_auto_gate_drift'; END IF;
  EXECUTE replace(v_def,v_old,v_new);

  -- The first CUSTOM notice is now payable for an existing approved request only.
  -- Never offer unsnapshotted generic self-service to a scoped CUSTOM tenant.
  v_def:=pg_get_functiondef('app.subscription_billing_due_state(uuid,timestamptz)'::regprocedure);
  v_old:=$old$  if v_expiry is null or v_package.id is null or coalesce(v_amount,0)<=0 then$old$;
  v_new:=$new$  if v_kind='trial' and v_package.code='custom' and v_interval='monthly'
      and coalesce(v_amount,0)<=0 and app.it_scoped_custom_billing_enabled(p_tenant_id) then
    select t.monthly_price into v_amount
    from public.tenant_custom_package_terms t
    join public.tenant_subscription_payment_requests r on r.tenant_id=t.tenant_id and r.requested_package_id=t.package_id
    where t.tenant_id=p_tenant_id and t.package_id=v_package.id and t.status='approved'
      and t.approved_at is not null and t.proposed_billing_interval='monthly'
      and t.monthly_discount_percent=0 and t.monthly_price>0 and t.monthly_price<=10000000
      and r.status in ('pending','under_review') and r.currency='THB'
      and r.metadata->>'kind'='payment_notice' and r.metadata->>'source'='it_custom_agreement'
      and r.metadata->>'billing_interval'='monthly'
      and r.metadata->'expected_amount'=to_jsonb(t.monthly_price)
      and jsonb_typeof(r.metadata->'custom_terms_snapshot')='object'
      and r.metadata->'custom_terms_snapshot'->>'terms_version' in (t.version::text,(t.version-1)::text)
      and r.metadata->'custom_terms_snapshot'->>'proposed_billing_interval'='monthly'
      and t.max_branches between 1 and 999999 and t.max_devices between 1 and 999999 and t.max_users between 1 and 999999
      and r.metadata->'custom_terms_snapshot'->>'max_branches'=t.max_branches::text
      and r.metadata->'custom_terms_snapshot'->>'max_devices'=t.max_devices::text
      and r.metadata->'custom_terms_snapshot'->>'max_users'=t.max_users::text
    order by r.created_at desc,r.id desc limit 1;
  end if;
  if v_expiry is null or v_package.id is null or coalesce(v_amount,0)<=0 then$new$;
  IF v_def IS NULL OR (length(v_def)-length(replace(v_def,v_old,'')))<>length(v_old)
    OR strpos(v_def,'it_scoped_custom_billing_enabled')>0
  THEN RAISE EXCEPTION 'custom_first_notice_due_drift'; END IF;
  v_def:=replace(v_def,v_old,v_new);
  v_old:=$old$  v_self_service:=not v_support
    and not v_prepaid$old$;
  v_new:=$new$  v_self_service:=not v_support
    and not (v_package.code='custom' and app.it_scoped_custom_billing_enabled(p_tenant_id))
    and not v_prepaid$new$;
  IF (length(v_def)-length(replace(v_def,v_old,'')))<>length(v_old)
  THEN RAISE EXCEPTION 'custom_checkout_gate_drift'; END IF;
  EXECUTE replace(v_def,v_old,v_new);

  -- For the scoped tenants, settlement must consume a snapshotted CUSTOM notice,
  -- and first activation must preserve the existing Auto setting instead of false.
  v_def:=pg_get_functiondef('public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text)'::regprocedure);
  v_old:=$old$  if lower(v_package.code)='custom' and v_req.metadata->>'source'='it_custom_agreement' then$old$;
  v_new:=$new$  if lower(v_package.code)='custom' and app.it_scoped_custom_billing_enabled(v_req.tenant_id)
     and v_req.metadata->>'source' is distinct from 'it_custom_agreement' then
    raise exception 'custom_terms_snapshot_missing';
  end if;
  if lower(v_package.code)='custom' and v_req.metadata->>'source'='it_custom_agreement' then$new$;
  IF v_def IS NULL OR (length(v_def)-length(replace(v_def,v_old,'')))<>length(v_old)
    OR strpos(v_def,'it_scoped_custom_billing_enabled')>0
  THEN RAISE EXCEPTION 'custom_settlement_source_drift'; END IF;
  v_def:=replace(v_def,v_old,v_new);
  v_old:=$old$      coalesce(nullif(v_req.currency,''),'THB'), false, v_base, v_new_expiry,$old$;
  v_new:=$new$      coalesce(nullif(v_req.currency,''),'THB'),
      case when lower(v_package.code)='custom' and v_contract.package_id=v_package.id
        and app.it_scoped_custom_billing_enabled(v_req.tenant_id)
        then coalesce(v_contract.auto_renew,false) else false end,
      v_base, v_new_expiry,$new$;
  IF (length(v_def)-length(replace(v_def,v_old,'')))<>length(v_old)
  THEN RAISE EXCEPTION 'custom_settlement_auto_flag_drift'; END IF;
  v_def:=replace(v_def,v_old,v_new);

  -- Existing settlement stores Bangkok canonical periods as timestamptz at
  -- local midnight, but ::date in the UTC database is the previous day.
  -- Preserve legacy behavior for every non-scoped payment. Only the exact
  -- four financial/document date casts for these CUSTOM tenants change.
  v_old:='v_base::date';
  v_new:=$date$case when lower(v_package.code)='custom' and app.it_scoped_custom_billing_enabled(v_req.tenant_id)
      then (v_base at time zone 'Asia/Bangkok')::date else v_base::date end$date$;
  IF (length(v_def)-length(replace(v_def,v_old,'')))<>4*length(v_old)
    THEN RAISE EXCEPTION 'custom_settlement_period_start_drift'; END IF;
  v_def:=replace(v_def,v_old,v_new);
  v_old:='v_new_expiry::date';
  v_new:=$date$case when lower(v_package.code)='custom' and app.it_scoped_custom_billing_enabled(v_req.tenant_id)
      then (v_new_expiry at time zone 'Asia/Bangkok')::date else v_new_expiry::date end$date$;
  IF (length(v_def)-length(replace(v_def,v_old,'')))<>4*length(v_old)
    THEN RAISE EXCEPTION 'custom_settlement_period_end_drift'; END IF;
  EXECUTE replace(v_def,v_old,v_new);
END
$patch$;
-- END EXACT CANDIDATE: supabase/verification/scoped-custom-payment-recurring-candidate.sql

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM (VALUES
      ('app.refresh_subscription_billing_lifecycle(timestamptz)','22f7528ad1913b00b09ad9addd3f2a13'),
      ('app.ensure_tenant_subscription_billing_cycle(uuid,timestamptz)','18b2bafdc5df237d96efa36782d53452'),
      ('app.subscription_billing_due_state(uuid,timestamptz)','73146aa5d7f13d3472cf663f624a3c52'),
      ('public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text)','46a27e9be308b7043fa2a1afdb1bda73')
    ) AS expected(signature,fingerprint)
    WHERE md5(rtrim(pg_get_functiondef(to_regprocedure(signature)), E';\n\r')) IS DISTINCT FROM fingerprint)
  THEN RAISE EXCEPTION 'install_postflight: original or patched function definition drift'; END IF;
END
$guard$;
DO $guard$
BEGIN
  IF (SELECT count(*) FROM cpi_scoped_release_acl) <> 4 OR EXISTS (
     SELECT 1 FROM cpi_scoped_release_acl a LEFT JOIN pg_proc p ON p.oid=a.oid
     WHERE p.oid IS NULL OR p.proowner IS DISTINCT FROM a.proowner
       OR p.proacl IS DISTINCT FROM a.proacl OR p.prosecdef IS DISTINCT FROM a.prosecdef
       OR p.proconfig IS DISTINCT FROM a.proconfig)
  THEN RAISE EXCEPTION 'existing function owner, grants or security settings drift'; END IF;
END
$guard$;
DO $guard$
DECLARE role_name text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.it_scoped_custom_billing_tenants)
     OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.it_scoped_custom_billing_tenants'::regclass AND relrowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.tenant_custom_package_terms'::regclass
          AND tgname='it_scoped_custom_terms_guard' AND tgenabled='O')
  THEN RAISE EXCEPTION 'release must remain disabled and enforce RLS'; END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF has_table_privilege(role_name,'public.it_scoped_custom_billing_tenants','INSERT,UPDATE,DELETE,TRUNCATE')
      OR has_function_privilege(role_name,'app.it_scoped_custom_first_notice(uuid,timestamptz)','EXECUTE')
      OR has_function_privilege(role_name,'app.it_scoped_custom_renewal_notice(uuid,uuid,timestamptz)','EXECUTE')
      OR has_function_privilege(role_name,'app.it_scoped_custom_billing_enabled(uuid)','EXECUTE')
      OR (role_name<>'service_role' AND (has_table_privilege(role_name,'public.it_scoped_custom_billing_tenants','SELECT')
        OR has_function_privilege(role_name,'public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)','EXECUTE')
        OR has_function_privilege(role_name,'public.it_scoped_custom_terms_guard()','EXECUTE')))
    THEN RAISE EXCEPTION 'unexpected scoped privilege for %', role_name; END IF;
  END LOOP;
  IF NOT has_table_privilege('service_role','public.it_scoped_custom_billing_tenants','SELECT')
     OR NOT has_function_privilege('service_role','public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)','EXECUTE')
     OR app.it_scoped_custom_billing_enabled('00000000-0000-4000-8000-000000000000')
  THEN RAISE EXCEPTION 'missing service privilege or scope is active'; END IF;
END
$guard$;
COMMIT;
