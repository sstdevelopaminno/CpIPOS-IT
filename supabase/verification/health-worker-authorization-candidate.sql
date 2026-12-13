-- Isolated candidate only; no login, password, membership or API exposure.
-- The definer is a dedicated non-login owner with privileges limited to this store.
-- The worker is a trusted signature-verifying capability, not an arbitrary client.
begin;
create role cpi_health_store_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role cpi_health_worker nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
alter schema cpi_health_private owner to cpi_health_store_owner;
alter table cpi_health_private.replay_state owner to cpi_health_store_owner;
alter function cpi_health_private.allocate_sequence() owner to cpi_health_store_owner;
alter function cpi_health_private.persist_verified_envelope(bigint,jsonb) owner to cpi_health_store_owner;
alter function cpi_health_private.allocate_sequence() security definer;
alter function cpi_health_private.persist_verified_envelope(bigint,jsonb) security definer;
revoke all on schema cpi_health_private from public,anon,authenticated,service_role,cpi_health_worker;
revoke all on cpi_health_private.replay_state from public,anon,authenticated,service_role,cpi_health_worker;
revoke all on function cpi_health_private.allocate_sequence() from public,anon,authenticated,service_role,cpi_health_worker;
revoke all on function cpi_health_private.persist_verified_envelope(bigint,jsonb) from public,anon,authenticated,service_role,cpi_health_worker;
grant usage on schema cpi_health_private to cpi_health_worker;
grant execute on function cpi_health_private.allocate_sequence(),cpi_health_private.persist_verified_envelope(bigint,jsonb) to cpi_health_worker;
-- Both existing bodies use a fixed pg_catalog search_path and qualified table names.
-- No direct table privilege or owner membership is given to the worker.
commit;
