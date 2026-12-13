-- Isolated follow-on candidate; no production installation.
begin;
alter table cpi_checkpoint_private.state add column attempt uuid, add column attempt_target bigint;
alter table cpi_checkpoint_private.state add constraint attempt_target_consistent check((attempt is null and attempt_target is null) or (attempt is not null and attempt_target is not null and attempt_target between 1 and 9007199254740991 and attempt_target>=reserved and attempt_target<=reserved+1));
alter table cpi_checkpoint_private.state add constraint pending_requires_attempt check(reserved=committed or attempt is not null);
-- Remove unfenced entry points, not merely their grants.
drop function cpi_checkpoint_private.reserve(bigint,text,bigint,text);
drop function cpi_checkpoint_private.finalize(bigint,text,bigint,text,text);
create function cpi_checkpoint_private.begin_attempt(g bigint,k text,expected bigint,prior_digest text)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare result uuid;
begin
 update cpi_checkpoint_private.state set attempt=gen_random_uuid(),attempt_target=reserved+1
 where singleton and enabled and generation=g and key_fingerprint=k and reserved=expected and committed=expected
 and digest is not distinct from prior_digest and attempt is null and reserved<9007199254740991
 returning attempt into result;
 return result;
end
$$;
create function cpi_checkpoint_private.reserve(g bigint,k text,expected bigint,prior_digest text,a uuid)
returns bigint language plpgsql security invoker set search_path=pg_catalog as $$
declare result bigint;
begin
 update cpi_checkpoint_private.state set reserved=reserved+1
 where singleton and enabled and generation=g and key_fingerprint=k and attempt=a
 and reserved=expected and committed=expected and digest is not distinct from prior_digest
 and attempt_target=expected+1 and reserved<9007199254740991 returning reserved into result;
 return result;
end
$$;
create function cpi_checkpoint_private.finalize(g bigint,k text,seq bigint,prior_digest text,new_digest text,a uuid)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if seq is null or seq<1 or seq>9007199254740991 or new_digest is null or new_digest !~ '^[a-f0-9]{64}$' then return false; end if;
 update cpi_checkpoint_private.state set committed=seq,digest=new_digest
 where singleton and enabled and generation=g and key_fingerprint=k and attempt=a
 and attempt_target=seq and reserved=seq and committed=seq-1 and digest is not distinct from prior_digest;
 return found;
end
$$;
-- Trusted authority only, after independently verifying both committed stores.
-- No release of a reservation that has not completed; no timeout or auto-reset.
create function cpi_checkpoint_private.acknowledge(g bigint,k text,seq bigint,confirmed_digest text,a uuid)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if seq is null or seq<1 or confirmed_digest is null then return false; end if;
 update cpi_checkpoint_private.state set attempt=null,attempt_target=null
 where singleton and enabled and generation=g and key_fingerprint=k and attempt=a
 and attempt_target=seq and reserved=seq and committed=seq and digest=confirmed_digest;
 return found;
end
$$;
revoke all on function cpi_checkpoint_private.begin_attempt(bigint,text,bigint,text),cpi_checkpoint_private.reserve(bigint,text,bigint,text,uuid),cpi_checkpoint_private.finalize(bigint,text,bigint,text,text,uuid),cpi_checkpoint_private.acknowledge(bigint,text,bigint,text,uuid) from public,anon,authenticated,service_role;
commit;
