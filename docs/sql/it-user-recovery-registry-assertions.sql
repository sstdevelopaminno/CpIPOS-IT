\set ON_ERROR_STOP on
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
\ir it-user-recovery-registry-candidate.sql
DO $$ BEGIN
 IF has_schema_privilege('anon','cpi_it_recovery','USAGE') OR has_schema_privilege('authenticated','cpi_it_recovery','USAGE') THEN RAISE EXCEPTION 'unexpected schema access'; END IF;
 IF has_table_privilege('service_role','cpi_it_recovery.user_intents','DELETE') THEN RAISE EXCEPTION 'unexpected delete privilege'; END IF;
END $$;
SET ROLE service_role;
INSERT INTO cpi_it_recovery.user_intents(intent_id,target_user_id,actor_user_id,operation,credential_change_requested)
VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','patch',false);
DO $$ BEGIN
 BEGIN
 INSERT INTO cpi_it_recovery.user_intents(intent_id,target_user_id,actor_user_id,operation)
 VALUES ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','archive');
 RAISE EXCEPTION 'duplicate unresolved intent accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
UPDATE cpi_it_recovery.user_intents SET state='manual_review';
RESET ROLE;
INSERT INTO cpi_it_recovery.metadata_evidence(evidence_id,intent_id)
VALUES ('00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000001');
SET ROLE service_role;
UPDATE cpi_it_recovery.user_intents SET state='verified',closed_at=clock_timestamp();
DO $$ BEGIN
 BEGIN
 UPDATE cpi_it_recovery.user_intents SET state='manual_review',closed_at=NULL;
 RAISE EXCEPTION 'verified intent reopened';
 EXCEPTION WHEN raise_exception THEN
 IF SQLERRM <> 'invalid recovery transition' THEN RAISE; END IF;
 END;
END $$;
RESET ROLE;
\echo CPI_IT_RECOVERY_REGISTRY_SYNTHETIC_PASS

DO $$ BEGIN
 IF has_function_privilege('anon','public.it_reserve_user_recovery_intent(uuid,uuid,uuid,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.it_reserve_user_recovery_intent(uuid,uuid,uuid,text)','EXECUTE')
 OR has_function_privilege('anon','public.it_mark_user_recovery_manual(uuid,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.it_mark_user_recovery_manual(uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected recovery RPC privilege'; END IF;
END $$;
SET ROLE service_role;
SELECT public.it_reserve_user_recovery_intent('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000013','patch');
DO $$ BEGIN
 IF public.it_mark_user_recovery_manual('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000014') IS NOT NULL THEN RAISE EXCEPTION 'wrong actor transitioned intent'; END IF;
 IF public.it_mark_user_recovery_manual('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000013') IS NULL THEN RAISE EXCEPTION 'manual transition missing'; END IF;
 BEGIN
 PERFORM public.it_reserve_user_recovery_intent('00000000-0000-4000-8000-000000000015','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000013','archive');
 RAISE EXCEPTION 'unresolved intent bypassed';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
RESET ROLE;
\echo CPI_IT_RECOVERY_RPC_BOUNDARY_SYNTHETIC_PASS

DO $check$ BEGIN
 IF has_function_privilege('anon','public.it_close_metadata_recovery_candidate(uuid,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.it_close_metadata_recovery_candidate(uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'closure RPC exposed'; END IF;
END $check$;
SET ROLE service_role;
INSERT INTO cpi_it_recovery.user_intents(intent_id,target_user_id,actor_user_id,operation,credential_change_requested)
VALUES ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000033','patch',false);
SELECT public.it_reserve_user_recovery_intent('00000000-0000-4000-8000-000000000034','00000000-0000-4000-8000-000000000035','00000000-0000-4000-8000-000000000033','patch');
DO $check$ BEGIN
 IF public.it_close_metadata_recovery_candidate('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000033') IS NOT NULL THEN RAISE EXCEPTION 'closure without evidence accepted'; END IF;
 IF has_table_privilege('service_role','cpi_it_recovery.metadata_evidence','INSERT') THEN RAISE EXCEPTION 'service role can manufacture evidence'; END IF;
END $check$;
RESET ROLE;
INSERT INTO cpi_it_recovery.metadata_evidence(evidence_id,intent_id)
VALUES ('00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000031');
SET ROLE service_role;
DO $check$ BEGIN
 IF public.it_close_metadata_recovery_candidate('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000036') IS NOT NULL THEN RAISE EXCEPTION 'wrong actor closed intent'; END IF;
 IF public.it_close_metadata_recovery_candidate('00000000-0000-4000-8000-000000000034','00000000-0000-4000-8000-000000000033') IS NOT NULL THEN RAISE EXCEPTION 'credential intent closed'; END IF;
 IF public.it_close_metadata_recovery_candidate('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000033') IS NULL THEN RAISE EXCEPTION 'metadata fixture closure failed'; END IF;
 IF public.it_close_metadata_recovery_candidate('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000033') IS NOT NULL THEN RAISE EXCEPTION 'duplicate closure accepted'; END IF;
END $check$;
RESET ROLE;
\echo CPI_IT_RECOVERY_METADATA_CLOSURE_SYNTHETIC_PASS

DO $check$ BEGIN
 BEGIN
 INSERT INTO cpi_it_recovery.metadata_evidence(evidence_id,intent_id)
 VALUES ('00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000034');
 RAISE EXCEPTION 'replayed evidence accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $check$;
\echo CPI_IT_RECOVERY_EVIDENCE_BINDING_SYNTHETIC_PASS

-- Freshness and scope failures: owner-created synthetic attestations only.
RESET ROLE;
INSERT INTO cpi_it_recovery.user_intents(intent_id,target_user_id,actor_user_id,operation,credential_change_requested,created_at)
VALUES
 ('00000000-0000-4000-8000-000000000051','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000071','patch',false,clock_timestamp()-interval '5 minutes'),
 ('00000000-0000-4000-8000-000000000052','00000000-0000-4000-8000-000000000062','00000000-0000-4000-8000-000000000071','patch',false,clock_timestamp()),
 ('00000000-0000-4000-8000-000000000053','00000000-0000-4000-8000-000000000063','00000000-0000-4000-8000-000000000071','patch',false,clock_timestamp()),
 ('00000000-0000-4000-8000-000000000054','00000000-0000-4000-8000-000000000064','00000000-0000-4000-8000-000000000071','patch',true,clock_timestamp());
INSERT INTO cpi_it_recovery.metadata_evidence(evidence_id,intent_id,recorded_at)
VALUES
 ('00000000-0000-4000-8000-000000000081','00000000-0000-4000-8000-000000000051',clock_timestamp()-interval '2 minutes'),
 ('00000000-0000-4000-8000-000000000082','00000000-0000-4000-8000-000000000052',clock_timestamp()+interval '5 minutes'),
 ('00000000-0000-4000-8000-000000000083','00000000-0000-4000-8000-000000000053',clock_timestamp()-interval '1 second'),
 ('00000000-0000-4000-8000-000000000084','00000000-0000-4000-8000-000000000054',clock_timestamp());
SET ROLE service_role;
DO $fresh$ DECLARE candidate uuid;
BEGIN
 FOREACH candidate IN ARRAY ARRAY['00000000-0000-4000-8000-000000000051'::uuid,'00000000-0000-4000-8000-000000000052'::uuid,'00000000-0000-4000-8000-000000000053'::uuid,'00000000-0000-4000-8000-000000000054'::uuid]
 LOOP
  IF public.it_close_metadata_recovery_candidate(candidate,'00000000-0000-4000-8000-000000000071') IS NOT NULL THEN RAISE EXCEPTION 'invalid evidence closed intent'; END IF;
  BEGIN
   UPDATE cpi_it_recovery.user_intents SET state='verified',closed_at=clock_timestamp() WHERE intent_id=candidate;
   RAISE EXCEPTION 'direct closure bypassed evidence fence';
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'invalid recovery transition' THEN RAISE; END IF;
  END;
 END LOOP;
 IF has_table_privilege('service_role','cpi_it_recovery.metadata_evidence','UPDATE') OR has_table_privilege('service_role','cpi_it_recovery.metadata_evidence','DELETE') THEN RAISE EXCEPTION 'evidence mutation privilege'; END IF;
END $fresh$;
RESET ROLE;
\echo CPI_IT_RECOVERY_EVIDENCE_FRESHNESS_SYNTHETIC_PASS

-- Separate verifier authority: synthetic identities only; no actual Auth calls.
RESET ROLE;
INSERT INTO cpi_it_recovery.user_intents(intent_id,target_user_id,actor_user_id,operation,credential_change_requested)
VALUES
 ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000093','patch',false),
 ('00000000-0000-4000-8000-000000000094','00000000-0000-4000-8000-000000000095','00000000-0000-4000-8000-000000000093','patch',true),
 ('00000000-0000-4000-8000-000000000096','00000000-0000-4000-8000-000000000097','00000000-0000-4000-8000-000000000093','patch',false);
INSERT INTO cpi_it_recovery.expected_metadata(intent_id,expected_role,expected_email,expected_full_name,expected_active,expected_archived)
VALUES
 ('00000000-0000-4000-8000-000000000091','it_support','fixture@example.invalid','Fixture User',true,false),
 ('00000000-0000-4000-8000-000000000094','it_support','fixture2@example.invalid','Fixture Two',true,false);
DO $roles$ BEGIN
 IF pg_has_role('service_role','cpi_recovery_verifier','MEMBER') THEN RAISE EXCEPTION 'writer inherits verifier'; END IF;
 IF has_table_privilege('service_role','cpi_it_recovery.expected_metadata','UPDATE') OR has_table_privilege('service_role','cpi_it_recovery.expected_metadata','INSERT') OR has_table_privilege('service_role','cpi_it_recovery.expected_metadata','DELETE') THEN RAISE EXCEPTION 'writer can change expected state'; END IF;
 IF has_table_privilege('cpi_recovery_verifier','cpi_it_recovery.expected_metadata','UPDATE') OR has_table_privilege('cpi_recovery_verifier','cpi_it_recovery.user_intents','UPDATE') THEN RAISE EXCEPTION 'verifier can mutate intent'; END IF;
 IF has_column_privilege('cpi_recovery_verifier','cpi_it_recovery.metadata_evidence','recorded_at','INSERT') THEN RAISE EXCEPTION 'verifier can supply evidence timestamp'; END IF;
 IF has_function_privilege('cpi_recovery_verifier','public.it_close_metadata_recovery_candidate(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'verifier can close intent'; END IF;
END $roles$;
SET ROLE cpi_recovery_verifier;
INSERT INTO cpi_it_recovery.metadata_evidence(evidence_id,intent_id)
VALUES ('00000000-0000-4000-8000-000000000098','00000000-0000-4000-8000-000000000091');
DO $roles$ BEGIN
 BEGIN
  INSERT INTO cpi_it_recovery.metadata_evidence(evidence_id,intent_id)
  VALUES ('00000000-0000-4000-8000-000000000099','00000000-0000-4000-8000-000000000094');
  RAISE EXCEPTION 'credential evidence accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO cpi_it_recovery.metadata_evidence(evidence_id,intent_id)
  VALUES ('00000000-0000-4000-8000-000000000100','00000000-0000-4000-8000-000000000096');
  RAISE EXCEPTION 'unbound evidence accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $roles$;
RESET ROLE;
SET ROLE service_role;
DO $roles$ BEGIN
 IF public.it_close_metadata_recovery_candidate('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000093') IS NULL THEN RAISE EXCEPTION 'bound fixture closure failed'; END IF;
END $roles$;
RESET ROLE;
\echo CPI_IT_RECOVERY_VERIFIER_ROLE_SYNTHETIC_PASS

-- Atomic reservation rollback and strict closure boundary.
SET ROLE service_role;
SELECT public.it_reserve_metadata_recovery_candidate('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000103','patch','it_support','fixture@example.invalid','Fixture User',true,false);
DO $atomic$ BEGIN
 BEGIN
 PERFORM public.it_reserve_metadata_recovery_candidate('00000000-0000-4000-8000-000000000104','00000000-0000-4000-8000-000000000105','00000000-0000-4000-8000-000000000103','patch','tenant_user','fixture@example.invalid','Fixture User',true,false);
 RAISE EXCEPTION 'invalid role accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM cpi_it_recovery.user_intents WHERE intent_id='00000000-0000-4000-8000-000000000104') THEN RAISE EXCEPTION 'partial reservation persisted'; END IF;
 IF public.it_close_bound_metadata_recovery_candidate('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000103') IS NOT NULL THEN RAISE EXCEPTION 'closure without evidence'; END IF;
END $atomic$;
RESET ROLE;
SET ROLE cpi_recovery_verifier;
INSERT INTO cpi_it_recovery.metadata_evidence(evidence_id,intent_id) VALUES ('00000000-0000-4000-8000-000000000106','00000000-0000-4000-8000-000000000101');
RESET ROLE;
SET ROLE service_role;
DO $atomic$ BEGIN
 IF public.it_close_bound_metadata_recovery_candidate('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000107') IS NOT NULL THEN RAISE EXCEPTION 'wrong actor closed'; END IF;
 IF public.it_close_bound_metadata_recovery_candidate('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000103') IS NULL THEN RAISE EXCEPTION 'bound closure failed'; END IF;
END $atomic$;
RESET ROLE;
\echo CPI_IT_RECOVERY_ATOMIC_EXPECTED_STATE_SYNTHETIC_PASS
