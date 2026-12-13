\set ON_ERROR_STOP on
create table public.fixture_customer_data (id bigint primary key, secret text);
revoke all on public.fixture_customer_data from public;
do $$
declare r text;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_schema_privilege(r,'cpi_health_private','USAGE') or has_function_privilege(r,'cpi_health_private.allocate_sequence()','EXECUTE') or has_function_privilege(r,'cpi_health_private.persist_verified_envelope(bigint,jsonb)','EXECUTE') then raise exception 'unexpected API access'; end if;
 end loop;
 if pg_has_role('cpi_health_worker','cpi_health_store_owner','MEMBER') or has_schema_privilege('cpi_health_worker','cpi_health_private','CREATE') or has_table_privilege('cpi_health_worker','cpi_health_private.replay_state','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_table_privilege('cpi_health_worker','public.fixture_customer_data','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'worker has broad privilege'; end if;
 if not has_function_privilege('cpi_health_worker','cpi_health_private.allocate_sequence()','EXECUTE') or not has_function_privilege('cpi_health_worker','cpi_health_private.persist_verified_envelope(bigint,jsonb)','EXECUTE') then raise exception 'missing capability'; end if;
end
$$;
set session authorization cpi_health_worker;
-- Check both identities: SET ROLE alone retains the original superuser authority.
do $$
begin
 if session_user <> 'cpi_health_worker' or current_user <> 'cpi_health_worker' then raise exception 'wrong fixture identity'; end if;
 begin perform * from cpi_health_private.replay_state; raise exception 'unexpected read'; exception when insufficient_privilege then null; end;
 begin update cpi_health_private.replay_state set accepted=0; raise exception 'unexpected update'; exception when insufficient_privilege then null; end;
 begin delete from cpi_health_private.replay_state; raise exception 'unexpected delete'; exception when insufficient_privilege then null; end;
 begin perform * from public.fixture_customer_data; raise exception 'unexpected customer read'; exception when insufficient_privilege then null; end;
 begin execute 'set role cpi_health_store_owner'; raise exception 'unexpected owner access'; exception when insufficient_privilege then null; end;
end
$$;
reset session authorization;
