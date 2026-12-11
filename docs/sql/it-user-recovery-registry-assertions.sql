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
