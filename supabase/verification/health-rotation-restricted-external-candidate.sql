-- Isolated fixture candidate; no production grants.
begin;
create function cpi_checkpoint_private.read_rotation_state() returns jsonb
language sql stable security definer set search_path=pg_catalog as $rotation$
 select jsonb_build_object('enabled',enabled,'generation',generation,'keyFingerprint',key_fingerprint,
 'reservedThrough',reserved,'committedThrough',committed,'envelopeDigest',digest,
 'pendingKeyFingerprint',pending_key_fingerprint,'attemptPending',attempt is not null)
 from cpi_checkpoint_private.state where singleton
$rotation$;
alter function cpi_checkpoint_private.read_rotation_state() owner to cpi_checkpoint_owner;
revoke all on function cpi_checkpoint_private.read_rotation_state() from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier,cpi_checkpoint_generation_two;
grant execute on function cpi_checkpoint_private.read_rotation_state() to cpi_checkpoint_rotation_admin;
commit;
