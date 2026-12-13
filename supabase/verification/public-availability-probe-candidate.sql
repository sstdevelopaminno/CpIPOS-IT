-- CANDIDATE ONLY. Never apply to production without approved ACL and JWT review.
begin;
create role cpi_availability_probe nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema public to cpi_availability_probe;
-- Effective privileges include PUBLIC even with NOINHERIT. Reject contaminated
-- schemas rather than revoking existing application privileges.
do $guard$
begin
 if exists (
  select 1 from pg_namespace n
  where n.nspname not in ('pg_catalog','information_schema')
    and n.nspname !~ '^pg_(toast|temp)'
    and has_schema_privilege('cpi_availability_probe',n.oid,'CREATE')
 ) or exists (
  select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname not in ('pg_catalog','information_schema')
    and n.nspname !~ '^pg_(toast|temp)'
    and has_schema_privilege('cpi_availability_probe',n.oid,'USAGE')
    and has_function_privilege('cpi_availability_probe',p.oid,'EXECUTE')
 ) or exists (
  select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname not in ('pg_catalog','information_schema')
    and n.nspname !~ '^pg_(toast|temp)'
    and has_schema_privilege('cpi_availability_probe',n.oid,'USAGE')
    and case when c.relkind='S' then
      has_sequence_privilege('cpi_availability_probe',c.oid,'USAGE,SELECT,UPDATE')
    when c.relkind in ('r','p','v','m','f') then
      has_table_privilege('cpi_availability_probe',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege('cpi_availability_probe',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    else false end
 ) then
  raise exception 'CPI_PROBE_UNSAFE_EFFECTIVE_PRIVILEGES';
 end if;
end
$guard$;
create function public.cpi_availability_probe() returns boolean
language sql stable security invoker set search_path=pg_catalog
as $$ select true $$;
revoke all on function public.cpi_availability_probe() from public,anon,authenticated,service_role;
grant execute on function public.cpi_availability_probe() to cpi_availability_probe;
-- No authenticator membership or JWT issuance: separate approval and live review.
commit;
