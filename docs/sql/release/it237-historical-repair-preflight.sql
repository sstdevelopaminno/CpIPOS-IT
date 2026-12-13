-- Read-only historical trial repair preflight. Supply :tenant_id via psql.
-- No identifiers or production snapshots belong in this repository.
\set ON_ERROR_STOP on
begin transaction isolation level repeatable read read only;
with evidence as (
  select c.id contract_id,c.tenant_id,c.started_at,c.ended_at,c.updated_at contract_revision,
         l.updated_at lifecycle_revision,l.lifecycle_status,l.access_locked,l.lock_reason,
         l.payment_review_status,l.first_package_started_at,l.current_package_started_at,l.subscription_expires_at,
         l.trial_started_at,l.trial_expires_at,l.retention_until,l.archive_after,
         d.lifecycle_kind,d.review_status,d.deletion_review_at,d.confirmed_at,d.confirmed_by,
         d.it_notified_at,d.mdm_release_required,d.mdm_release_completed_at,
         (select count(*) from public.tenant_subscription_contracts x where x.tenant_id=c.tenant_id) contract_count,
         (select count(*) from public.tenant_subscription_payment_requests x where x.tenant_id=c.tenant_id) request_count,
         (select count(*) from public.tenant_subscription_settlements x where x.tenant_id=c.tenant_id) settlement_count,
         (select count(*) from public.tenant_subscription_receipts x where x.tenant_id=c.tenant_id) receipt_count,
         (select count(*) from public.tenant_billing_cycles x where x.tenant_id=c.tenant_id) cycle_count,
         (select count(*) from public.tenant_subscription_support_requests x where x.tenant_id=c.tenant_id and x.status in ('queued','open','in_progress')) open_support_count
  from public.tenant_subscription_contracts c
  join public.tenant_data_lifecycle l on l.tenant_id=c.tenant_id
  left join public.tenant_lifecycle_deletion_reviews d on d.tenant_id=c.tenant_id
  where c.tenant_id=:'tenant_id'::uuid and c.status='trial'
)
select contract_id,contract_revision,lifecycle_revision,started_at,ended_at,lifecycle_status,
       contract_count,request_count,settlement_count,receipt_count,cycle_count,open_support_count,
       retention_until,archive_after,deletion_review_at,
       ended_at+interval '8 days' as policy_trial_review_at,
       greatest(retention_until,ended_at+interval '8 days') as proposed_retention_floor,
       greatest(archive_after,ended_at+interval '8 days') as proposed_archive_floor,
       case when deletion_review_at>ended_at+interval '8 days' then true else false end as review_date_would_shorten,
       case when contract_count<>1 or request_count<>0 or settlement_count<>0 or receipt_count<>0
         or open_support_count<>0 or confirmed_at is not null or confirmed_by is not null
         or it_notified_at is not null or mdm_release_completed_at is not null
         or mdm_release_required is true or review_status is distinct from 'watching'
         or payment_review_status is distinct from 'none' or access_locked
         or lock_reason is not null or ended_at<=now()
         then 'BLOCKED_EVIDENCE'
         else 'MANUAL_POLICY_AND_REPAIR_APPROVAL_REQUIRED'
       end as disposition
from evidence;
rollback;
