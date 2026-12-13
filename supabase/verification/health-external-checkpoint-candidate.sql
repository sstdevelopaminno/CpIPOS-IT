-- Standalone PostgreSQL candidate: install ONLY in an independent recovery domain.
-- Not a migration. Owner-only fixture, no runtime grants or API exposure.
begin;
create schema cpi_checkpoint_private;
revoke all on schema cpi_checkpoint_private from public,anon,authenticated,service_role;
create table cpi_checkpoint_private.state (
 singleton boolean primary key check(singleton),
 generation bigint not null check(generation between 1 and 9007199254740991),
 key_fingerprint text not null check(key_fingerprint ~ '^[a-f0-9]{64}$'),
 enabled boolean not null default false,
 reserved bigint not null default 0 check(reserved between 0 and 9007199254740991),
 committed bigint not null default 0 check(committed between 0 and reserved),
 digest text,
 check(reserved-committed between 0 and 1),
 check((committed=0 and digest is null) or (committed>0 and digest is not null and digest ~ '^[a-f0-9]{64}$'))
);
alter table cpi_checkpoint_private.state enable row level security;
revoke all on cpi_checkpoint_private.state from public,anon,authenticated,service_role;
-- No initial key or enabled state supplied by the candidate.
create function cpi_checkpoint_private.reserve(g bigint,k text,expected bigint,prior_digest text)
returns bigint language plpgsql security invoker set search_path=pg_catalog as $$
declare result bigint;
begin
 update cpi_checkpoint_private.state set reserved=reserved+1
 where singleton and enabled and generation=g and key_fingerprint=k
 and reserved=expected and committed=expected and digest is not distinct from prior_digest
 and reserved<9007199254740991 returning reserved into result;
 return result;
end
$$;
-- Trusted authority must verify signature AND independently read committed local evidence
-- before calling. Digest shape is not proof of either.
create function cpi_checkpoint_private.finalize(g bigint,k text,seq bigint,prior_digest text,new_digest text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if new_digest is null or new_digest !~ '^[a-f0-9]{64}$' then return false; end if;
 update cpi_checkpoint_private.state set committed=seq,digest=new_digest
 where singleton and enabled and generation=g and key_fingerprint=k
 and reserved=seq and committed=seq-1 and digest is not distinct from prior_digest;
 return found;
end
$$;
revoke all on function cpi_checkpoint_private.reserve(bigint,text,bigint,text),cpi_checkpoint_private.finalize(bigint,text,bigint,text,text) from public,anon,authenticated,service_role;
commit;
