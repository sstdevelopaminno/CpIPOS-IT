\set ON_ERROR_STOP on
do $$
declare role_name text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_schema_privilege(role_name,'cpi_health_private','USAGE') or has_table_privilege(role_name,'cpi_health_private.replay_state','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or has_function_privilege(role_name,'cpi_health_private.allocate_sequence()','EXECUTE') or has_function_privilege(role_name,'cpi_health_private.accept_sequence(bigint)','EXECUTE') then raise exception 'unexpected access'; end if;
 end loop;
 if cpi_health_private.accept_sequence(null) or cpi_health_private.accept_sequence(-1) or cpi_health_private.accept_sequence(1) then raise exception 'unallocated sequence accepted'; end if;
end
$$;
begin;
select cpi_health_private.allocate_sequence();
rollback;
do $$
begin
 if (select allocated from cpi_health_private.replay_state)<>0 then raise exception 'allocation rollback failed'; end if;
end
$$;
