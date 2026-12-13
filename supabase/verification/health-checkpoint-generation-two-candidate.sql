-- Disposable fixture only. Trusted rotation verifier must verify dual-key proof before staging.
begin;
alter table cpi_checkpoint_private.state add column rotation_anchor_digest text, add column rotation_anchor_sequence bigint, add column historical_key_fingerprint text;
create function cpi_checkpoint_private.stage_generation_two(old_key text,new_key text,seq bigint,prior_digest text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 update cpi_checkpoint_private.state set generation=2,key_fingerprint=new_key,pending_key_fingerprint=null,
 historical_key_fingerprint=old_key,rotation_anchor_sequence=seq,rotation_anchor_digest=prior_digest
 where singleton and not enabled and generation=1 and key_fingerprint=old_key and pending_key_fingerprint=new_key
 and attempt is null and reserved=seq and committed=seq and digest is not distinct from prior_digest;
 return found;
end
$$;
create function cpi_checkpoint_private.enable_generation_two(new_key text,seq bigint,prior_digest text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 update cpi_checkpoint_private.state set enabled=true
 where singleton and not enabled and generation=2 and key_fingerprint=new_key and pending_key_fingerprint is null
 and historical_key_fingerprint is not null and rotation_anchor_sequence=seq and rotation_anchor_digest is not distinct from prior_digest
 and attempt is null and reserved=seq and committed=seq and digest is not distinct from prior_digest;
 return found;
end
$$;
alter function cpi_checkpoint_private.stage_generation_two(text,text,bigint,text) owner to cpi_checkpoint_owner;
alter function cpi_checkpoint_private.enable_generation_two(text,bigint,text) owner to cpi_checkpoint_owner;
revoke all on function cpi_checkpoint_private.stage_generation_two(text,text,bigint,text),cpi_checkpoint_private.enable_generation_two(text,bigint,text) from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier;
grant execute on function cpi_checkpoint_private.stage_generation_two(text,text,bigint,text),cpi_checkpoint_private.enable_generation_two(text,bigint,text) to cpi_checkpoint_rotation_admin;
-- Old external publisher identity cannot submit a new generation even with public fingerprint.
create role cpi_checkpoint_generation_two nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
revoke execute on function cpi_checkpoint_private.begin_attempt(bigint,text,bigint,text),cpi_checkpoint_private.reserve(bigint,text,bigint,text,uuid) from cpi_checkpoint_publisher;
grant usage on schema cpi_checkpoint_private to cpi_checkpoint_generation_two;
grant execute on function cpi_checkpoint_private.read_checkpoint(),cpi_checkpoint_private.begin_attempt(bigint,text,bigint,text),cpi_checkpoint_private.reserve(bigint,text,bigint,text,uuid) to cpi_checkpoint_generation_two;
commit;
