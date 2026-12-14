-- Isolated local evidence read capability; no production login mapping.
begin;
create role cpi_health_checkpoint_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create function cpi_health_private.read_committed() returns jsonb
language sql security definer set search_path=pg_catalog as $$
 select jsonb_build_object('allocated',allocated,'accepted',accepted,'latestEnvelope',latest_envelope)
 from cpi_health_private.replay_state where singleton
$$;
alter function cpi_health_private.read_committed() owner to cpi_health_store_owner;
revoke all on function cpi_health_private.read_committed() from public,anon,authenticated,service_role,cpi_health_worker,cpi_health_checkpoint_reader;
revoke all on cpi_health_private.replay_state from cpi_health_checkpoint_reader;
grant usage on schema cpi_health_private to cpi_health_checkpoint_reader;
grant execute on function cpi_health_private.read_committed() to cpi_health_checkpoint_reader,cpi_health_worker;
commit;
