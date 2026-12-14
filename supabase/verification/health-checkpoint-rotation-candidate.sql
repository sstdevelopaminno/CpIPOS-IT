-- Isolated candidate: freeze a quiescent checkpoint before rotation.
-- Does not change the active signing key or enable a new generation.
begin;
alter table cpi_checkpoint_private.state add column pending_key_fingerprint text;
alter table cpi_checkpoint_private.state add constraint rotation_pending_valid check(
 pending_key_fingerprint is null or (not enabled and attempt is null and reserved=committed
 and pending_key_fingerprint ~ '^[a-f0-9]{64}$' and pending_key_fingerprint<>key_fingerprint
 and generation<9007199254740991));
create role cpi_checkpoint_rotation_admin nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create function cpi_checkpoint_private.freeze_for_rotation(g bigint,k text,seq bigint,prior_digest text,new_key text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new_key is null or new_key !~ '^[a-f0-9]{64}$' or new_key=k then return false; end if;
 update cpi_checkpoint_private.state set enabled=false,pending_key_fingerprint=new_key
 where singleton and enabled and pending_key_fingerprint is null and attempt is null
 and generation=g and generation<9007199254740991 and key_fingerprint=k
 and reserved=seq and committed=seq and digest is not distinct from prior_digest;
 return found;
end
$$;
alter function cpi_checkpoint_private.freeze_for_rotation(bigint,text,bigint,text,text) owner to cpi_checkpoint_owner;
revoke all on function cpi_checkpoint_private.freeze_for_rotation(bigint,text,bigint,text,text) from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier;
grant usage on schema cpi_checkpoint_private to cpi_checkpoint_rotation_admin;
grant execute on function cpi_checkpoint_private.freeze_for_rotation(bigint,text,bigint,text,text) to cpi_checkpoint_rotation_admin;
commit;
