\set ON_ERROR_STOP on
-- Run this file ONLY on the disposable CI fixture database. All UUIDs,
-- amounts, receipt data and bank references here are invented test values.
\ir scoped-custom-payment-realistic-schema.sql
BEGIN;
INSERT INTO public.users_profiles(id,email,full_name) VALUES
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','actor@example.invalid','Synthetic IT operator');
INSERT INTO public.it_communication_settings(id,billing_legal_name_th,billing_legal_name_en,billing_email,billing_vat_registered)
VALUES('default','Synthetic issuer','Synthetic issuer','billing@example.invalid',false);
INSERT INTO public.subscription_packages(id,code,name,monthly_price,yearly_price,max_branches,max_devices,max_users,retention_months,quota_mode)
VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','custom','Synthetic CUSTOM',0,0,1,1,1,NULL,'custom'),
('abababab-abab-4bab-8bab-abababababab','standard','Synthetic standard',250,3000,1,1,2,6,'standard');
INSERT INTO public.tenants(id,code,name,package_id)
VALUES
('11111111-1111-4111-8111-111111111111','fixture-a','Synthetic A','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
('22222222-2222-4222-8222-222222222222','fixture-b','Synthetic B','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
('33333333-3333-4333-8333-333333333333','fixture-c','Synthetic C','abababab-abab-4bab-8bab-abababababab'),
('44444444-4444-4444-8444-444444444444','fixture-d','Synthetic D','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
INSERT INTO public.it_scoped_custom_billing_tenants VALUES
('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
INSERT INTO public.tenant_custom_package_terms(tenant_id,package_id,status,version,proposed_billing_interval,monthly_price,yearly_price,
 monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,retention_months,approved_at,approved_by)
SELECT id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','approved',8,'monthly',
CASE code WHEN 'fixture-a' THEN 5123 WHEN 'fixture-b' THEN 3876 ELSE 7000 END,0,0,0,3,4,7,12,now(),
'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' FROM public.tenants WHERE code<>'fixture-c';

INSERT INTO public.tenant_subscription_contracts(id,tenant_id,package_id,status,amount_per_cycle,auto_renew,started_at,ended_at,created_at)
SELECT gen_random_uuid(),id,package_id,CASE WHEN code='fixture-c' THEN 'active' ELSE 'trial' END,
CASE WHEN code='fixture-c' THEN 250 ELSE 0 END,code NOT IN ('fixture-b','fixture-c'),
now()-interval '10 days',CASE WHEN code='fixture-a' THEN now()-interval '1 day' ELSE now()+interval '2 days' END,now()-interval '10 days'
FROM public.tenants;

INSERT INTO public.tenant_data_lifecycle(tenant_id,lifecycle_status,trial_started_at,trial_expires_at,
  first_package_started_at,current_package_started_at,subscription_expires_at,access_locked,lock_reason)
SELECT id,CASE code WHEN 'fixture-a' THEN 'expired' WHEN 'fixture-c' THEN 'active' ELSE 'trial' END,
CASE WHEN code<>'fixture-c' THEN now()-interval '10 days' END,
CASE WHEN code='fixture-a' THEN now()-interval '1 day' WHEN code<>'fixture-c' THEN now()+interval '2 days' END,
CASE WHEN code='fixture-c' THEN now()-interval '1 month' END,
CASE WHEN code='fixture-c' THEN now()-interval '1 month' END,
CASE WHEN code='fixture-c' THEN now()+interval '2 days' END,
code='fixture-a',CASE WHEN code='fixture-a' THEN 'trial_expired' END
FROM public.tenants;

-- The existing scheduler must create just A's scoped notice, not B (Auto OFF).
-- A's ordinary trial-expired lock is not undone by merely issuing a notice.
SET ROLE service_role;
SELECT app.refresh_subscription_billing_lifecycle(now());
SELECT app.refresh_subscription_billing_lifecycle(now());
DO $test$
DECLARE a jsonb; b jsonb; c jsonb; d jsonb;
BEGIN
 a:=public.subscription_billing_due_state('11111111-1111-4111-8111-111111111111');
 b:=public.subscription_billing_due_state('22222222-2222-4222-8222-222222222222');
 c:=public.subscription_billing_due_state('33333333-3333-4333-8333-333333333333');
 d:=public.subscription_billing_due_state('44444444-4444-4444-8444-444444444444');
 IF a->>'status' IS DISTINCT FROM 'pending' OR (a->>'outstanding')::numeric IS DISTINCT FROM 5123
   OR a->>'self_service_payment_allowed' IS DISTINCT FROM 'false'
   OR NOT (a->>'access_locked')::boolean OR a->>'lock_reason' IS DISTINCT FROM 'trial_expired'
   OR (SELECT count(*) FROM public.tenant_subscription_payment_requests)<>1
   OR b->>'status' IS DISTINCT FROM 'not_payable' OR d->>'status' IS DISTINCT FROM 'not_payable'
   OR c->>'self_service_payment_allowed' IS DISTINCT FROM 'true' OR (c->>'outstanding')::numeric IS DISTINCT FROM 250
 THEN RAISE EXCEPTION 'initial scheduler/checkout/scope mismatch: A=% B=% C=% D=%',a,b,c,d; END IF;
 IF EXISTS(SELECT 1 FROM public.tenant_subscription_settlements) OR EXISTS(SELECT 1 FROM public.tenant_subscription_receipts)
 THEN RAISE EXCEPTION 'notice generated a paid record'; END IF;
END $test$;

-- B intentionally has Auto OFF. Existing IT manual prepare still produces a payable request.
SELECT public.it_scoped_custom_payment_transition('22222222-2222-4222-8222-222222222222',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',8,'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','prepare','monthly','trial_conversion','{"expected_amount":3876}');
DO $test$
DECLARE b jsonb;
BEGIN
 b:=public.subscription_billing_due_state('22222222-2222-4222-8222-222222222222');
 IF b->>'status' IS DISTINCT FROM 'pending' OR (b->>'outstanding')::numeric IS DISTINCT FROM 3876
 THEN RAISE EXCEPTION 'manual checkout not payable: %',b; END IF;
END $test$;
-- IT cannot settle a merely pending notice; incorrect amount remains rejected.
DO $test$
DECLARE r uuid;
BEGIN
 SELECT id INTO r FROM public.tenant_subscription_payment_requests WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND status='pending';
 BEGIN
  PERFORM public.settle_subscription_payment(r,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','fixture-A-first',now(),5123);
  RAISE EXCEPTION 'pending unexpectedly settled';
 EXCEPTION WHEN others THEN IF sqlerrm<>'request_not_under_review' THEN RAISE; END IF; END;
END $test$;
-- Simulate only the existing slip submission state in this disposable DB.
-- This is not an HTTP upload, bank transaction, OCR check or customer message.
UPDATE public.tenant_subscription_payment_requests SET status='under_review',
 amount_reported=(metadata->>'expected_amount')::numeric,evidence_url='fixture-only',auto_check_status='needs_review'
WHERE status='pending';
DO $test$
DECLARE r uuid; out1 jsonb; replay jsonb; b jsonb;
BEGIN
 SELECT id INTO r FROM public.tenant_subscription_payment_requests WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND status='under_review';
 BEGIN
  PERFORM public.settle_subscription_payment(r,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','fixture-A-first',now(),1);
  RAISE EXCEPTION 'incorrect amount unexpectedly settled';
 EXCEPTION WHEN others THEN IF sqlerrm<>'verified_amount_mismatch' THEN RAISE; END IF; END;
 out1:=public.settle_subscription_payment(r,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','fixture-A-first',now(),5123);
 replay:=public.settle_subscription_payment(r,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','fixture-A-first',now(),5123);
 b:=public.settle_subscription_payment('dddddddd-dddd-4ddd-8ddd-dddddddddddd','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','fixture-B-first',now(),3876);
 IF out1->>'first_paid_activation' IS DISTINCT FROM 'true'
   OR replay->>'already_settled' IS DISTINCT FROM 'true' OR replay->>'receipt_id' IS DISTINCT FROM out1->>'receipt_id'
   OR b->>'first_paid_activation' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'first settlement/replay mismatch'; END IF;
 IF (SELECT count(*) FROM public.tenant_subscription_receipts)<>2 OR (SELECT count(*) FROM public.tenant_subscription_settlements)<>2
 THEN RAISE EXCEPTION 'first payment receipt cardinality'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_subscription_contracts
  WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND status='active' AND auto_renew AND amount_per_cycle=5123
    AND max_branches=3 AND max_devices=4 AND max_users=7)
 OR NOT EXISTS(SELECT 1 FROM public.tenant_subscription_contracts
  WHERE tenant_id='22222222-2222-4222-8222-222222222222' AND status='active' AND NOT auto_renew AND amount_per_cycle=3876)
 OR EXISTS(SELECT 1 FROM public.tenant_subscription_runtime
   WHERE tenant_id IN ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')
    AND (access_locked OR lifecycle_status<>'active' OR payment_review_status<>'approved'))
 THEN RAISE EXCEPTION 'verified settlement did not preserve scoped Auto/limits/runtime'; END IF;
END $test$;

-- Month two, using the real expiry computed by real settlement (simulated time
-- affects only this isolated scheduler call, not production or bank time).
DO $test$
DECLARE asof timestamptz; a jsonb; b jsonb; req uuid; cycle uuid; prior_start date; prior_end date; paid jsonb; replay jsonb;
BEGIN
 SELECT subscription_expires_at-interval '2 days' INTO asof FROM public.tenant_data_lifecycle WHERE tenant_id='11111111-1111-4111-8111-111111111111';
 PERFORM app.refresh_subscription_billing_lifecycle(asof);
 PERFORM app.refresh_subscription_billing_lifecycle(asof);
 a:=public.subscription_billing_due_state('11111111-1111-4111-8111-111111111111',asof);
 b:=public.subscription_billing_due_state('22222222-2222-4222-8222-222222222222',asof);
 SELECT id,(metadata->>'billing_cycle_id')::uuid INTO req,cycle FROM public.tenant_subscription_payment_requests
  WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND status='pending' AND request_type='renewal';
 IF req IS NULL OR cycle IS NULL OR a->>'open_request_id' IS DISTINCT FROM req::text
   OR a->>'billing_cycle_id' IS DISTINCT FROM cycle::text OR (a->>'outstanding')::numeric IS DISTINCT FROM 5123
   OR (SELECT count(*) FROM public.tenant_subscription_payment_requests WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND status='pending')<>1
   OR EXISTS(SELECT 1 FROM public.tenant_subscription_payment_requests WHERE tenant_id='22222222-2222-4222-8222-222222222222' AND status='pending')
   OR EXISTS(SELECT 1 FROM public.tenant_billing_cycles WHERE tenant_id='22222222-2222-4222-8222-222222222222' AND status NOT IN ('paid','cancelled'))
 THEN RAISE EXCEPTION 'month two canonical cycle / Auto off: A=% B=%',a,b; END IF;
 SELECT period_start,period_end INTO prior_start,prior_end FROM public.tenant_billing_cycles WHERE id=cycle;
 UPDATE public.tenant_subscription_payment_requests SET status='under_review',amount_reported=5123,evidence_url='fixture-renewal'
 WHERE id=req;
 paid:=public.settle_subscription_payment(req,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','fixture-A-second',now(),5123);
 replay:=public.settle_subscription_payment(req,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','fixture-A-second',now(),5123);
 IF paid->>'billing_cycle_id' IS DISTINCT FROM cycle::text OR (paid->>'period_start')::date IS DISTINCT FROM prior_start OR (paid->>'period_end')::date IS DISTINCT FROM prior_end
   OR paid->>'first_paid_activation' IS DISTINCT FROM 'false' OR replay->>'already_settled' IS DISTINCT FROM 'true'
   OR (SELECT count(*) FROM public.tenant_subscription_receipts WHERE tenant_id='11111111-1111-4111-8111-111111111111')<>2
   OR NOT EXISTS(SELECT 1 FROM public.tenant_subscription_settlements s WHERE s.billing_cycle_id=cycle
      AND s.period_start=prior_start AND s.period_end=prior_end)
   OR NOT EXISTS(SELECT 1 FROM public.tenant_subscription_receipts r WHERE r.billing_cycle_id=cycle
      AND (r.package_snapshot->>'period_start')::date=prior_start AND (r.package_snapshot->>'period_end')::date=prior_end)
   OR NOT EXISTS(SELECT 1 FROM public.tenant_subscription_contracts WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND status='active' AND auto_renew)
   OR EXISTS(SELECT 1 FROM public.tenant_subscription_payment_requests WHERE tenant_id IN ('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'))
 THEN RAISE EXCEPTION 'month two settlement / scope mismatch: paid=% replay=% canonical=%..%',paid,replay,prior_start,prior_end; END IF;
 BEGIN
  UPDATE public.tenant_subscription_receipts SET amount=1 WHERE id=(paid->>'receipt_id')::uuid;
  RAISE EXCEPTION 'receipt unexpectedly editable';
 EXCEPTION WHEN others THEN IF sqlerrm<>'immutable_subscription_financial_record' THEN RAISE; END IF; END;
END $test$;

-- B's renewal can be opened by IT even with Auto OFF, and must still need review.
SELECT public.it_scoped_custom_payment_transition('22222222-2222-4222-8222-222222222222',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',8,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','prepare','monthly','renewal','{"expected_amount":3876}');
DO $test$
DECLARE b jsonb;
BEGIN
 b:=public.subscription_billing_due_state('22222222-2222-4222-8222-222222222222');
 IF b->>'open_request_id' IS DISTINCT FROM 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
   OR (b->>'outstanding')::numeric IS DISTINCT FROM 3876
   OR (SELECT count(*) FROM public.tenant_subscription_settlements)<>3
   OR (SELECT count(*) FROM public.tenant_subscription_receipts)<>3
   OR has_function_privilege('anon','public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text)','EXECUTE')
   OR has_function_privilege('authenticated','public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)','EXECUTE')
   OR has_function_privilege('service_role','app.it_scoped_custom_renewal_notice(uuid,uuid,timestamptz)','EXECUTE')
 THEN RAISE EXCEPTION 'manual renewal or privilege regression: %',b; END IF;
END $test$;
RESET ROLE;
ROLLBACK;
-- Verify that not a single synthetic tenant, payment, settlement or receipt persists.
DO $test$ BEGIN
 IF EXISTS(SELECT 1 FROM public.tenants) OR EXISTS(SELECT 1 FROM public.tenant_subscription_payment_requests)
 OR EXISTS(SELECT 1 FROM public.tenant_subscription_settlements) OR EXISTS(SELECT 1 FROM public.tenant_subscription_receipts)
 THEN RAISE EXCEPTION 'fixture did not roll back'; END IF;
END $test$;
SELECT 'REAL DEFINITION FIXTURE PASS: manual and auto first/renewal flow, real settlement, receipt and runtime on synthetic data only' AS result;
