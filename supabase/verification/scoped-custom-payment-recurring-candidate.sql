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
