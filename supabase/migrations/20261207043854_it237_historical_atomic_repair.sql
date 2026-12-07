-- DRAFT / NOT A REGISTERED MIGRATION. No production deployment or execution.
-- Historical data repair, separate from ordinary IT Support date editing.
-- Requires approved tenant-specific evidence and retention floor before release.
begin;
create function app.it237_protected_trial_review_floor(p_tenant uuid,p_trial_end timestamptz)
returns timestamptz language sql stable security invoker
set search_path=pg_catalog,public,app
as $floor$
 select d.deletion_review_at from public.tenant_lifecycle_deletion_reviews d
 where d.tenant_id=p_tenant and d.lifecycle_kind='trial'
 and d.service_ended_at=p_trial_end
 and d.metadata->>'it237_preserve_review_floor'='true'
$floor$;
revoke all on function app.it237_protected_trial_review_floor(uuid,timestamptz) from public,anon,authenticated;
-- Both scheduler writers must preserve the approved floor for this trial window.
-- Exact anchor check rejects any unexpected deployed function drift.
do $patch$
declare
 d text;
 old_text text;
 new_text text;
begin
 d:=pg_get_functiondef('app.refresh_tenant_deletion_reviews(timestamptz)'::regprocedure);
 old_text:=$old$when l.first_package_started_at is null then l.trial_expires_at + interval '8 days'$old$;
 new_text:=$new$when l.first_package_started_at is null then greatest(l.trial_expires_at + interval '8 days',app.it237_protected_trial_review_floor(l.tenant_id,l.trial_expires_at))$new$;
 if (length(d)-length(replace(d,old_text,'')))<>length(old_text) then raise exception 'it237_unexpected_deletion_scheduler'; end if;
 execute replace(d,old_text,new_text);
 d:=pg_get_functiondef('app.refresh_subscription_billing_lifecycle(timestamptz)'::regprocedure);
 old_text:=$old$retention_until=l.trial_expires_at+interval '8 days',$old$;
 new_text:=$new$retention_until=greatest(l.trial_expires_at+interval '8 days',app.it237_protected_trial_review_floor(l.tenant_id,l.trial_expires_at)),$new$;
 if (length(d)-length(replace(d,old_text,'')))<>length(old_text) then raise exception 'it237_unexpected_billing_scheduler'; end if;
 execute replace(d,old_text,new_text);
end $patch$;

-- Deliberately not wired to a public API. Only a reviewed privileged
-- maintenance transaction may call this invoker function. Dry-run by default.
-- p_approval_ref is an audit reference, not proof of external approval itself.
create function app.it237_reconcile_historical_trial_candidate(
 p_tenant uuid,p_contract uuid,p_cycle uuid,p_actor uuid,
 p_contract_revision timestamptz,p_lifecycle_revision timestamptz,
 p_review_revision timestamptz,p_cycle_revision timestamptz,
 p_approved_floor timestamptz,p_approval_ref text,p_apply boolean default false
) returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public,app
as $repair$
declare
 c public.tenant_subscription_contracts%rowtype;
 l public.tenant_data_lifecycle%rowtype;
 d public.tenant_lifecycle_deletion_reviews%rowtype;
 b public.tenant_billing_cycles%rowtype;
 v_now timestamptz;
 v_floor timestamptz;
 v_reason text:=nullif(trim(p_approval_ref),'');
begin
 -- Service role may inspect a dry run; only the direct DB maintenance owner
 -- may apply after independent approval and backup/restore evidence.
 if current_user not in ('service_role','postgres') or not exists(
  select 1 from public.users_profiles u where u.id=p_actor and u.platform_role::text='it_admin'
    and u.is_active and u.archived_at is null
 ) then raise exception 'historical_repair_forbidden'; end if;
 if p_apply is true and current_user<>'postgres' then raise exception 'historical_repair_maintenance_owner_required'; end if;
 if v_reason is null or length(v_reason)<8 or length(v_reason)>600 or p_approved_floor is null
 then raise exception 'historical_repair_approval_required'; end if;
 -- Shared settlement lock order. NOWAIT on review/billing to avoid waiting
 -- on a concurrent deletion decision or background billing transaction.
 perform 1 from public.tenants where id=p_tenant and is_active for update;
 if not found then raise exception 'historical_tenant_conflict'; end if;
 select * into l from public.tenant_data_lifecycle where tenant_id=p_tenant for update;
 if not found or l.updated_at is distinct from p_lifecycle_revision then raise exception 'historical_lifecycle_conflict'; end if;
 select * into c from public.tenant_subscription_contracts where id=p_contract and tenant_id=p_tenant for update;
 if not found or c.updated_at is distinct from p_contract_revision then raise exception 'historical_contract_conflict'; end if;
 select * into d from public.tenant_lifecycle_deletion_reviews where tenant_id=p_tenant for update nowait;
 if not found or d.updated_at is distinct from p_review_revision then raise exception 'historical_review_conflict'; end if;
 select * into b from public.tenant_billing_cycles where id=p_cycle and tenant_id=p_tenant for update nowait;
 if not found or b.updated_at is distinct from p_cycle_revision then raise exception 'historical_billing_conflict'; end if;
 v_now:=clock_timestamp();
 -- Only the observed historical defect shape; no generic repair or status escalation.
 if c.status<>'trial' or c.started_at>v_now or c.ended_at is null or c.ended_at<=v_now
  or c.ended_at<=c.started_at
  or c.metadata->>'source' is distinct from 'cpipos_it_store_provisioning_p0'
  or l.metadata->>'source' is distinct from 'cpipos_it_store_provisioning_p0'
  or c.metadata->>'verified_activation' is not null
  or l.metadata ?| array['last_verified_settlement_id','last_verified_payment_request_id','prepaid_activation_state','provisional_payment_request_id','deletion_confirmed_at']
  or l.lifecycle_status<>'expired' or l.access_locked or l.lock_reason is not null
  or l.payment_review_status<>'none' or l.payment_reviewed_at is not null or l.payment_reviewed_by is not null
  or l.grace_until is not null or l.data_home<>'primary' or l.desired_data_home<>'primary' or l.migration_status<>'idle'
  or (l.trial_started_at,l.trial_expires_at,l.first_package_started_at,l.current_package_started_at,l.subscription_expires_at)
     is distinct from (c.started_at,c.ended_at,c.started_at,c.started_at,c.ended_at)
  or not exists(select 1 from public.tenants t where t.id=p_tenant and t.package_id=c.package_id)
  or (select count(*) from public.tenant_subscription_contracts x where x.tenant_id=p_tenant)<>1
  or exists(select 1 from public.tenant_subscription_payment_requests x where x.tenant_id=p_tenant)
  or exists(select 1 from public.tenant_subscription_settlements x where x.tenant_id=p_tenant)
  or exists(select 1 from public.tenant_subscription_receipts x where x.tenant_id=p_tenant)
  or exists(select 1 from public.tenant_subscription_support_requests x where x.tenant_id=p_tenant and x.status in ('queued','open','in_progress'))
  or (select count(*) from public.tenant_billing_cycles x where x.tenant_id=p_tenant)<>1
  or b.status<>'open' or b.amount_paid is distinct from 0::numeric or b.package_id is distinct from c.package_id
  or b.metadata->>'source' is distinct from 'tenant_contract_admin_correction'
  or d.lifecycle_kind<>'subscription' or d.review_status<>'watching' or d.service_ended_at is distinct from c.ended_at
  or d.confirmed_by is not null or d.confirmed_at is not null or d.confirmation_note is not null or d.it_notified_at is not null
  or d.mdm_release_required or d.mdm_release_completed_at is not null
  or not exists(select 1 from public.audit_logs a where a.tenant_id=p_tenant and a.target_id=c.id and a.action='tenant_contract_dates_updated'
      and a.before_data->>'status'='trial' and a.after_data->>'status'='trial'
      and (a.after_data->>'started_at')::timestamptz=c.started_at
      and (a.after_data->>'ended_at')::timestamptz=c.ended_at)
 then raise exception 'historical_repair_evidence_conflict'; end if;
 v_floor:=greatest(d.deletion_review_at,c.ended_at+interval '8 days',l.retention_until,l.archive_after);
 if p_approved_floor is distinct from v_floor then raise exception 'historical_retention_floor_not_approved'; end if;
 if p_apply is not true then return jsonb_build_object('applied',false,'disposition','eligible_for_review','protected_floor',v_floor,'billing_unchanged',true); end if;
 -- Only derived lifecycle/review state changes. No write to contract, cycle,
 -- settlements, receipts, payment review, prices or entitlement tables.
 update public.tenant_data_lifecycle set lifecycle_status='trial',
  first_package_started_at=null,current_package_started_at=null,subscription_expires_at=null,
  retention_until=v_floor,archive_after=v_floor,updated_at=v_now
 where tenant_id=p_tenant;
 update public.tenant_lifecycle_deletion_reviews set lifecycle_kind='trial',
  access_grace_until=c.ended_at,deletion_review_at=v_floor,updated_at=v_now,
  metadata=metadata||jsonb_build_object('it237_preserve_review_floor',true,'it237_approval_ref',v_reason)
 where tenant_id=p_tenant;
 if not exists(select 1 from public.tenant_subscription_runtime r where r.tenant_id=p_tenant
   and r.lifecycle_status='trial' and not r.access_locked and r.expires_at=c.ended_at)
 or not exists(select 1 from public.tenant_subscription_contracts x where x.id=c.id and to_jsonb(x)=to_jsonb(c))
 or not exists(select 1 from public.tenant_billing_cycles x where x.id=b.id and to_jsonb(x)=to_jsonb(b))
 then raise exception 'historical_repair_postcondition_failed'; end if;
 insert into public.audit_logs(tenant_id,actor_user_id,actor_role,action,target_table,target_id,metadata,
   user_id,role,module,entity_type,entity_id,before_data,after_data)
 values(p_tenant,p_actor,'it_admin','historical_trial_lifecycle_reconciled','tenant_subscription_contracts',c.id,
   jsonb_build_object('approval_ref',v_reason,'billing_unchanged',true,'protected_floor',v_floor),
   p_actor,'it_admin','it_admin','tenant_subscription_contracts',c.id::text,
   jsonb_build_object('lifecycle',to_jsonb(l),'review',to_jsonb(d)),
   jsonb_build_object('lifecycle_status','trial','protected_floor',v_floor,'review_kind','trial'));
 return jsonb_build_object('applied',true,'protected_floor',v_floor,'billing_unchanged',true);
end $repair$;
revoke all on function app.it237_reconcile_historical_trial_candidate(uuid,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,text,boolean) from public,anon,authenticated;
grant execute on function app.it237_reconcile_historical_trial_candidate(uuid,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,text,boolean) to service_role;
commit;
