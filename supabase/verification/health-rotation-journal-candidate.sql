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
commit;
