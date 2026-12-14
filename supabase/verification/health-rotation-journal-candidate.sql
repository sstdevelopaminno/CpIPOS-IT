-- Isolated candidate only. Install after generation-two checkpoint candidate.
-- Journal records a verified transition; no production activation or automatic recovery.
begin;
create table cpi_checkpoint_private.rotation_journal (
 singleton boolean primary key default true check(singleton),
 from_generation bigint not null check(from_generation=1),
 to_generation bigint not null check(to_generation=2),
 old_key text not null check(old_key ~ '^[a-f0-9]{64}$'),
 new_key text not null check(new_key ~ '^[a-f0-9]{64}$' and new_key<>old_key),
 anchor_sequence bigint not null check(anchor_sequence between 0 and 9007199254740991),
 anchor_digest text,
 proof_digest text not null check(proof_digest ~ '^[a-f0-9]{64}$'),
 phase integer not null default 0 check(phase between 0 and 4),
 check ((anchor_sequence=0 and anchor_digest is null) or
 (anchor_sequence>0 and anchor_digest is not null and anchor_digest ~ '^[a-f0-9]{64}$'))
);
alter table cpi_checkpoint_private.rotation_journal owner to cpi_checkpoint_owner;
revoke all on cpi_checkpoint_private.rotation_journal from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier,cpi_checkpoint_rotation_admin,cpi_checkpoint_generation_two;
-- Only trusted rotation admin may record independently verified proof digest.
-- SQL does not verify Ed25519; no journal operation grants activation.
create function cpi_checkpoint_private.record_rotation_journal(old_key text,new_key text,seq bigint,prior_digest text,verified_proof_digest text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform 1 from cpi_checkpoint_private.state s
 where s.singleton and not s.enabled and s.generation=1 and s.key_fingerprint=old_key
 and s.pending_key_fingerprint=new_key and s.attempt is null and s.reserved=seq and s.committed=seq
 and s.digest is not distinct from prior_digest for update;
 if not found then return false; end if;
 insert into cpi_checkpoint_private.rotation_journal(from_generation,to_generation,old_key,new_key,anchor_sequence,anchor_digest,proof_digest)
 values(1,2,old_key,new_key,seq,prior_digest,verified_proof_digest) on conflict do nothing;
 return found;
end
$$;
alter function cpi_checkpoint_private.record_rotation_journal(text,text,bigint,text,text) owner to cpi_checkpoint_owner;
revoke all on function cpi_checkpoint_private.record_rotation_journal(text,text,bigint,text,text) from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier,cpi_checkpoint_generation_two;
grant execute on function cpi_checkpoint_private.record_rotation_journal(text,text,bigint,text,text) to cpi_checkpoint_rotation_admin;
-- Phase 0: frozen external anchor; 1: external staged; 2: local staged
-- 3: local enabled; 4: external enabled. Local phases require independent
-- read-back by the trusted coordinator; this SQL cannot attest remote state.
create function cpi_checkpoint_private.advance_rotation_journal(expected_phase integer, expected_proof text, expected_old text, expected_new text, expected_seq bigint, expected_digest text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $rotation$
begin
 if expected_phase is null or expected_phase not between 0 and 3 then return false; end if;
 perform 1 from cpi_checkpoint_private.state s where s.singleton
 and s.generation=2 and s.key_fingerprint=expected_new
 and s.historical_key_fingerprint=expected_old and s.rotation_anchor_sequence=expected_seq
 and s.rotation_anchor_digest is not distinct from expected_digest
 and s.reserved=expected_seq and s.committed=expected_seq
 and s.digest is not distinct from expected_digest and s.attempt is null
 and s.pending_key_fingerprint is null and s.enabled=(expected_phase=3)
 for update;
 if not found then return false; end if;
 update cpi_checkpoint_private.rotation_journal j set phase=expected_phase+1
 where j.singleton and j.phase=expected_phase and j.proof_digest=expected_proof
 and j.old_key=expected_old and j.new_key=expected_new and j.anchor_sequence=expected_seq
 and j.anchor_digest is not distinct from expected_digest;
 return found;
end
$rotation$;
alter function cpi_checkpoint_private.advance_rotation_journal(integer,text,text,text,bigint,text) owner to cpi_checkpoint_owner;
revoke all on function cpi_checkpoint_private.advance_rotation_journal(integer,text,text,text,bigint,text) from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier,cpi_checkpoint_generation_two;
grant execute on function cpi_checkpoint_private.advance_rotation_journal(integer,text,text,text,bigint,text) to cpi_checkpoint_rotation_admin;
create function cpi_checkpoint_private.read_rotation_journal()
returns jsonb language sql stable security definer set search_path=pg_catalog as $rotation$
 select to_jsonb(j) - 'singleton' from cpi_checkpoint_private.rotation_journal j where singleton
$rotation$;
alter function cpi_checkpoint_private.read_rotation_journal() owner to cpi_checkpoint_owner;
revoke all on function cpi_checkpoint_private.read_rotation_journal() from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier,cpi_checkpoint_generation_two;
grant execute on function cpi_checkpoint_private.read_rotation_journal() to cpi_checkpoint_rotation_admin;

-- Publication fence: the authority must not advertise or reserve a generation
-- until the durable journal matches its immutable rotation anchor.
create function cpi_checkpoint_private.rotation_publication_ready(g bigint,k text,old_k text,anchor_seq bigint,anchor_digest text)
returns boolean language sql stable security invoker set search_path=pg_catalog as $rotation$
 select g=1 or (g=2 and exists (
  select 1 from cpi_checkpoint_private.rotation_journal j
  where j.singleton and j.phase=4 and j.from_generation=1 and j.to_generation=g
  and j.new_key=k and j.old_key=old_k and j.anchor_sequence=anchor_seq
  and j.anchor_digest is not distinct from $5
 ))
$rotation$;
alter function cpi_checkpoint_private.rotation_publication_ready(bigint,text,text,bigint,text) owner to cpi_checkpoint_owner;
revoke all on function cpi_checkpoint_private.rotation_publication_ready(bigint,text,text,bigint,text) from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier,cpi_checkpoint_rotation_admin,cpi_checkpoint_generation_two;
create or replace function cpi_checkpoint_private.read_checkpoint() returns jsonb
language sql security definer set search_path=pg_catalog as $rotation$
 select jsonb_build_object('generation',generation,'keyFingerprint',key_fingerprint,
 'enabled',enabled and cpi_checkpoint_private.rotation_publication_ready(generation,key_fingerprint,historical_key_fingerprint,rotation_anchor_sequence,rotation_anchor_digest),
 'reservedThrough',reserved,'committedThrough',committed,'envelopeDigest',digest)
 from cpi_checkpoint_private.state where singleton
$rotation$;
create or replace function cpi_checkpoint_private.begin_attempt(g bigint,k text,expected bigint,prior_digest text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $rotation$
declare result uuid;
begin
 update cpi_checkpoint_private.state s set attempt=gen_random_uuid(),attempt_target=reserved+1
 where singleton and enabled and generation=g and key_fingerprint=k and reserved=expected and committed=expected
 and digest is not distinct from prior_digest and attempt is null and reserved<9007199254740991
 and cpi_checkpoint_private.rotation_publication_ready(s.generation,s.key_fingerprint,s.historical_key_fingerprint,s.rotation_anchor_sequence,s.rotation_anchor_digest)
 returning attempt into result;
 return result;
end
$rotation$;
create or replace function cpi_checkpoint_private.reserve(g bigint,k text,expected bigint,prior_digest text,a uuid)
returns bigint language plpgsql security definer set search_path=pg_catalog as $rotation$
declare result bigint;
begin
 update cpi_checkpoint_private.state s set reserved=reserved+1
 where singleton and enabled and generation=g and key_fingerprint=k and attempt=a
 and reserved=expected and committed=expected and digest is not distinct from prior_digest
 and attempt_target=expected+1 and reserved<9007199254740991
 and cpi_checkpoint_private.rotation_publication_ready(s.generation,s.key_fingerprint,s.historical_key_fingerprint,s.rotation_anchor_sequence,s.rotation_anchor_digest)
 returning reserved into result;
 return result;
end
$rotation$;
commit;
