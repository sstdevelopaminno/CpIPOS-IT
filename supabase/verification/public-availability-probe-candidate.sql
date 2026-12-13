-- CANDIDATE ONLY: do not run in production without isolated ACL/role/JWT review.
-- Apply independently to each approved database; no customer table access or data writes.
begin;
create role cpi_availability_probe nologin noinherit;
grant usage on schema public to cpi_availability_probe;
create function public.cpi_availability_probe() returns boolean
language sql stable security invoker set search_path=pg_catalog
as $$ select true $$;
revoke all on function public.cpi_availability_probe() from public,anon,authenticated,service_role;
grant execute on function public.cpi_availability_probe() to cpi_availability_probe;
-- Intentionally DO NOT grant role to authenticator here. A separately reviewed
-- JWT issuer / role-assumption configuration and ACL audit are required before use.
commit;
