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
INSERT INTO cpi_it_recovery.user_intents(intent_id,target_user_id,actor_user_id,operation)
VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','patch');
DO $$ BEGIN
 BEGIN
 INSERT INTO cpi_it_recovery.user_intents(intent_id,target_user_id,actor_user_id,operation)
 VALUES ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','archive');
 RAISE EXCEPTION 'duplicate unresolved intent accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
UPDATE cpi_it_recovery.user_intents SET state='manual_review';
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
