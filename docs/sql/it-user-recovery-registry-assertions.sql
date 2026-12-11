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
