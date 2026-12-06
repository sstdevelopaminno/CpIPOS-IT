-- Issue #237 candidate only. Register with Supabase CLI and rehearse in
-- disposable PostgreSQL before release. No existing data is backfilled here.
begin;
CREATE OR REPLACE FUNCTION app.reconcile_subscription_billing_period_to_contract(p_contract_id uuid, p_actor_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_contract public.tenant_subscription_contracts%rowtype;
  v_settlement public.tenant_subscription_settlements%rowtype;
  v_cycle public.tenant_billing_cycles%rowtype;
  v_receipt public.tenant_subscription_receipts%rowtype;
  v_open_cycle public.tenant_billing_cycles%rowtype;
  v_start date;
  v_end date;
  v_next_start date;
  v_next_end date;
  v_actor uuid;
  v_reason text:=nullif(left(trim(coalesce(p_reason,'')),600),'');
begin
  select * into v_contract
  from public.tenant_subscription_contracts
  where id=p_contract_id
  for update;
  if not found then raise exception 'contract_not_found'; end if;
  -- Trial dates are never paid billing periods. Use the atomic trial RPC.
  if v_contract.status='trial' then
    return jsonb_build_object('reconciled',false,'reason','trial_requires_atomic_date_correction');
  end if;
  if v_contract.started_at is null
     or v_contract.ended_at is null
     or v_contract.ended_at<=v_contract.started_at then
    return jsonb_build_object('reconciled',false,'reason','contract_window_invalid');
  end if;

  v_start:=(v_contract.started_at at time zone 'Asia/Bangkok')::date;
  v_end:=(v_contract.ended_at at time zone 'Asia/Bangkok')::date;
  v_next_start:=v_end;
  v_next_end:=app.billing_period_end_date(
    v_next_start,
    case when v_contract.billing_interval='yearly' then 'yearly' else 'monthly' end
  );

  select s.* into v_settlement
  from public.tenant_subscription_settlements s
  where s.tenant_id=v_contract.tenant_id
    and s.package_id=v_contract.package_id
  order by s.created_at desc,s.id desc
  limit 1;

  if v_settlement.id is not null then
    select * into v_cycle
    from public.tenant_billing_cycles
    where id=v_settlement.billing_cycle_id
    for update;

    if v_cycle.id is not null
       and (v_cycle.period_start<>v_start or v_cycle.period_end<>v_end) then
      update public.tenant_billing_cycles
      set period_start=v_start,
          period_end=v_end,
          updated_at=now(),
          metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
            'period_source','tenant_contract_admin_correction',
            'contract_id',v_contract.id,
            'corrected_at',now()
          )
      where id=v_cycle.id;

      select * into v_receipt
      from public.tenant_subscription_receipts
      where billing_cycle_id=v_cycle.id
      order by issued_at desc
      limit 1;

      if v_receipt.id is not null then
        insert into public.tenant_subscription_receipt_annotations(
          receipt_id,tenant_id,correction_note,updated_at,updated_by,metadata
        ) values (
          v_receipt.id,v_contract.tenant_id,
          coalesce(v_reason,'แก้ไขช่วงบริการให้ตรงตามสัญญา Tenants / Stores')
            ||' · ช่วงบริการที่ถูกต้อง '||v_start::text||' ถึง '||v_end::text
            ||' · ยอดรับเงินจริง เลขอ้างอิงธนาคาร เลขที่ใบเสร็จ และ Settlement เดิมไม่เปลี่ยนแปลง',
          now(),p_actor_id,
          jsonb_build_object(
            'source','tenant_contract_period_reconciliation',
            'contract_id',v_contract.id,
            'original_period_start',v_receipt.package_snapshot->>'period_start',
            'original_period_end',v_receipt.package_snapshot->>'period_end',
            'corrected_period_start',v_start,
            'corrected_period_end',v_end,
            'settlement_immutable',true,
            'receipt_snapshot_immutable',true
          )
        )
        on conflict(receipt_id) do update set
          correction_note=excluded.correction_note,
          updated_at=excluded.updated_at,
          updated_by=excluded.updated_by,
          metadata=coalesce(public.tenant_subscription_receipt_annotations.metadata,'{}'::jsonb)
            ||excluded.metadata;
      end if;
    end if;
  end if;

  select bc.* into v_open_cycle
  from public.tenant_billing_cycles bc
  where bc.tenant_id=v_contract.tenant_id
    and bc.package_id=v_contract.package_id
    and bc.status not in ('paid','cancelled')
    and coalesce(bc.amount_paid,0)<coalesce(bc.amount_due,0)
    and not exists(
      select 1 from public.tenant_subscription_settlements s
      where s.billing_cycle_id=bc.id
    )
  order by bc.created_at desc
  limit 1
  for update;

  if v_open_cycle.id is not null then
    update public.tenant_billing_cycles
    set period_start=v_next_start,
        period_end=v_next_end,
        amount_due=coalesce(nullif(v_contract.amount_per_cycle,0),amount_due),
        updated_at=now(),
        metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
          'source','tenant_contract_admin_correction',
          'contract_id',v_contract.id,
          'last_synced_at',now()
        )
    where id=v_open_cycle.id;
  end if;

  update public.tenant_data_lifecycle
  set first_package_started_at=coalesce(first_package_started_at,v_contract.started_at),
      current_package_started_at=v_contract.started_at,
      subscription_expires_at=case
        when lifecycle_status='trial' then subscription_expires_at
        else v_contract.ended_at
      end,
      updated_at=now()
  where tenant_id=v_contract.tenant_id;

  select id into v_actor from public.users_profiles where id=p_actor_id;
  if v_actor is not null then
    insert into public.audit_logs(
      tenant_id,actor_user_id,actor_role,action,target_table,target_id,metadata,
      user_id,role,module,entity_type,entity_id,before_data,after_data
    ) values (
      v_contract.tenant_id,v_actor,'it_admin',
      'subscription_billing_period_contract_reconciled',
      'tenant_subscription_contracts',v_contract.id,
      jsonb_build_object(
        'reason',v_reason,'contract_id',v_contract.id,
        'financial_records_immutable',true
      ),
      v_actor,'it_admin','it_admin',
      'tenant_subscription_contracts',v_contract.id::text,
      '{}'::jsonb,
      jsonb_build_object(
        'current_period_start',v_start,
        'current_period_end',v_end,
        'next_period_start',v_next_start,
        'next_period_end',v_next_end
      )
    );
  end if;

  return jsonb_build_object(
    'reconciled',true,
    'tenant_id',v_contract.tenant_id,
    'contract_id',v_contract.id,
    'current_period_start',v_start,
    'current_period_end',v_end,
    'next_period_start',v_next_start,
    'next_period_end',v_next_end,
    'financial_records_immutable',true
  );
end;
$function$;

-- Old admin date editor must fail closed for trials after this candidate is
-- installed; the RPC below intentionally uses a separate audit metadata key.
create or replace function app.sync_admin_contract_billing_period()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,app
as $function$
declare
  v_correction jsonb:=coalesce(new.metadata->'last_admin_contract_correction','{}'::jsonb);
  v_old_correction jsonb:=coalesce(old.metadata->'last_admin_contract_correction','{}'::jsonb);
  v_actor uuid;
  v_reason text;
begin
  if (new.started_at,new.ended_at) is not distinct from (old.started_at,old.ended_at)
     or v_correction=v_old_correction then return new; end if;
  if old.status='trial' or new.status='trial' then
    raise exception 'trial_requires_atomic_date_correction';
  end if;
  if coalesce(v_correction->>'corrected_by','') ~ '^[0-9a-fA-F-]{36}$' then
    v_actor:=(v_correction->>'corrected_by')::uuid;
  end if;
  v_reason:=nullif(v_correction->>'reason','');
  perform app.reconcile_subscription_billing_period_to_contract(new.id,v_actor,v_reason);
  return new;
end;
$function$;

create function public.it_correct_trial_contract_dates_v1(
  p_tenant uuid,p_contract uuid,p_actor uuid,p_expected_updated_at timestamptz,
  p_start timestamptz,p_end timestamptz,p_reason text
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public,app
as $trial$
declare
  c public.tenant_subscription_contracts%rowtype;
  l public.tenant_data_lifecycle%rowtype;
  v_now timestamptz:=clock_timestamp();
  v_expired boolean;
  v_reason text:=nullif(left(trim(coalesce(p_reason,'')),600),'');
  v_status text;
begin
  if current_user<>'service_role' or not exists(
    select 1 from public.users_profiles u where u.id=p_actor
      and u.platform_role::text='it_admin' and u.is_active and u.archived_at is null
  ) then raise exception 'trial_correction_forbidden'; end if;
  if v_reason is null or length(v_reason)<4 or p_start is null or p_end is null
    or p_start>v_now or p_end<=p_start then raise exception 'trial_correction_invalid_window_or_reason'; end if;
  -- Match the existing settlement lock order: tenant -> lifecycle -> contract.
  -- Never lock a payment request after these rows; settlement locks it first.
  perform 1 from public.tenants t where t.id=p_tenant and t.is_active for update;
  if not found then raise exception 'trial_correction_requires_evidence_review'; end if;
  select * into l from public.tenant_data_lifecycle where tenant_id=p_tenant for update;
  if not found then raise exception 'trial_correction_requires_evidence_review'; end if;
  select * into c from public.tenant_subscription_contracts
    where id=p_contract and tenant_id=p_tenant for update;
  if not found or c.status<>'trial' then raise exception 'trial_contract_required'; end if;
  if c.updated_at is distinct from p_expected_updated_at then raise exception 'trial_contract_conflict'; end if;
  if not exists(select 1 from public.tenants t where t.id=p_tenant and t.is_active and t.package_id=c.package_id)
    or exists(select 1 from public.tenant_subscription_contracts x where x.tenant_id=p_tenant and x.id<>c.id)
    or l.lifecycle_status not in ('trial','expired')
    or l.data_home<>'primary' or l.desired_data_home<>'primary' or l.migration_status<>'idle'
    or l.first_package_started_at is not null or l.current_package_started_at is not null or l.subscription_expires_at is not null
    or coalesce(l.payment_review_status,'none')<>'none'
    or coalesce(l.lock_reason,'') not in ('','trial_expired')
    or (l.access_locked and l.lock_reason is distinct from 'trial_expired')
    or exists(select 1 from public.tenant_subscription_payment_requests r where r.tenant_id=p_tenant)
    or exists(select 1 from public.tenant_subscription_settlements s where s.tenant_id=p_tenant)
    or exists(select 1 from public.tenant_billing_cycles b where b.tenant_id=p_tenant)
    or exists(select 1 from public.tenant_lifecycle_deletion_reviews d where d.tenant_id=p_tenant)
    or exists(select 1 from public.it_tenant_deletion_review_queue d where d.tenant_id=p_tenant)
    or (l.retention_until is not null and l.retention_until<=p_end)
    or (l.archive_after is not null and l.archive_after<=p_end)
  then raise exception 'trial_correction_requires_evidence_review'; end if;
  v_now:=clock_timestamp();
  v_expired:=p_end<=v_now;
  v_status:=case when v_expired then 'expired' else 'trial' end;
  if (c.started_at,c.ended_at,l.trial_started_at,l.trial_expires_at,l.lifecycle_status,l.access_locked,l.lock_reason)
    is not distinct from (p_start,p_end,p_start,p_end,v_status,v_expired,case when v_expired then 'trial_expired' else null end)
  then return jsonb_build_object('corrected',false,'reason','already_current'); end if;
  -- Do not touch paid markers, plan, price, billing interval, payment review,
  -- retention, settlement, receipt, or feature entitlement.
  update public.tenant_subscription_contracts
    set started_at=p_start,ended_at=p_end,updated_at=v_now,
      metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('last_trial_date_correction',jsonb_build_object('reason',v_reason,'corrected_at',v_now,'corrected_by',p_actor))
    where id=c.id and tenant_id=p_tenant;
  update public.tenant_data_lifecycle
    set trial_started_at=p_start,trial_expires_at=p_end,lifecycle_status=v_status,
      access_locked=v_expired,lock_reason=case when v_expired then 'trial_expired' else null end,updated_at=v_now
    where tenant_id=p_tenant;
  -- Existing lifecycle trigger synchronizes runtime in the same transaction.
  if not exists(select 1 from public.tenant_subscription_runtime r where r.tenant_id=p_tenant
      and r.lifecycle_status=v_status and r.access_locked=v_expired
      and r.expires_at is not distinct from (case when v_status='trial' then p_end else l.subscription_expires_at end))
  then raise exception 'trial_runtime_sync_failed'; end if;
  insert into public.audit_logs(tenant_id,actor_user_id,actor_role,action,target_table,target_id,metadata,
    user_id,role,module,entity_type,entity_id,before_data,after_data)
  values(p_tenant,p_actor,'it_admin','trial_contract_dates_atomically_corrected','tenant_subscription_contracts',c.id,
    jsonb_build_object('reason',v_reason,'payment_facts_unchanged',true),p_actor,'it_admin','it_admin','tenant_subscription_contracts',c.id::text,
    jsonb_build_object('started_at',c.started_at,'ended_at',c.ended_at,'lifecycle_status',l.lifecycle_status,'access_locked',l.access_locked),
    jsonb_build_object('started_at',p_start,'ended_at',p_end,'lifecycle_status',v_status,'access_locked',v_expired));
  return jsonb_build_object('corrected',true,'lifecycle_status',v_status);
end;
$trial$;
revoke all on function public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text) to service_role;
commit;
