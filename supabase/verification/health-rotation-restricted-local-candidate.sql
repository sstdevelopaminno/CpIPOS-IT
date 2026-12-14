-- Isolated fixture candidate; no production grants.
begin;
create function cpi_health_private.read_rotation_state() returns jsonb
language sql stable security definer set search_path=pg_catalog as $rotation$
 select jsonb_build_object('allocated',allocated,'accepted',accepted,'latestEnvelope',latest_envelope,
 'generation',generation,'writesEnabled',writes_enabled,'activeKeyFingerprint',active_key_fingerprint)
 from cpi_health_private.replay_state where singleton
$rotation$;
alter function cpi_health_private.read_rotation_state() owner to cpi_health_store_owner;
revoke all on function cpi_health_private.read_rotation_state() from public,anon,authenticated,service_role,cpi_health_worker,cpi_health_checkpoint_reader,cpi_health_generation_one,cpi_health_generation_two;
grant execute on function cpi_health_private.read_rotation_state() to cpi_health_rotation_admin;
commit;
