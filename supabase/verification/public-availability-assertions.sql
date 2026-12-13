\set ON_ERROR_STOP on
do $assert$
begin
 if not has_function_privilege('cpi_availability_probe','public.cpi_availability_probe()','EXECUTE') then raise exception 'probe denied'; end if;
 if has_function_privilege('anon','public.cpi_availability_probe()','EXECUTE') or has_function_privilege('authenticated','public.cpi_availability_probe()','EXECUTE') or has_function_privilege('service_role','public.cpi_availability_probe()','EXECUTE') then raise exception 'unexpected probe grant'; end if;
 if has_function_privilege('cpi_availability_probe','public.fixture_private_rpc()','EXECUTE') then raise exception 'private RPC accessible'; end if;
 if has_schema_privilege('cpi_availability_probe','net','USAGE') or has_schema_privilege('cpi_availability_probe','app','USAGE') then raise exception 'private schema accessible'; end if;
 if has_table_privilege('cpi_availability_probe','public.fixture_customer','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'customer table accessible'; end if;
 if pg_has_role('cpi_availability_probe','service_role','MEMBER') or pg_has_role('authenticator','cpi_availability_probe','MEMBER') then raise exception 'unexpected role membership'; end if;
 if exists(select 1 from pg_roles where rolname='cpi_availability_probe' and (rolcanlogin or rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)) then raise exception 'unsafe role attributes'; end if;
end
$assert$;
set role cpi_availability_probe;
do $runtime$
begin
 if public.cpi_availability_probe() is distinct from true then raise exception 'probe false'; end if;
 begin perform secret from public.fixture_customer; raise exception 'unexpected SELECT'; exception when insufficient_privilege then null; end;
 begin insert into public.fixture_customer values(2,'blocked'); raise exception 'unexpected INSERT'; exception when insufficient_privilege then null; end;
 begin update public.fixture_customer set secret='blocked'; raise exception 'unexpected UPDATE'; exception when insufficient_privilege then null; end;
 begin delete from public.fixture_customer; raise exception 'unexpected DELETE'; exception when insufficient_privilege then null; end;
 begin perform public.fixture_private_rpc(); raise exception 'unexpected RPC'; exception when insufficient_privilege then null; end;
 begin perform app.fixture_definer(); raise exception 'unexpected definer'; exception when insufficient_privilege then null; end;
 begin perform net.fixture_network(); raise exception 'unexpected network'; exception when insufficient_privilege then null; end;
end
$runtime$;
reset role;
