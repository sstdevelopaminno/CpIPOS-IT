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
