-- Isolated authorization candidate. No login or production role mapping.
begin;
create role cpi_checkpoint_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role cpi_checkpoint_publisher nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role cpi_checkpoint_verifier nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
alter schema cpi_checkpoint_private owner to cpi_checkpoint_owner;
alter table cpi_checkpoint_private.state owner to cpi_checkpoint_owner;
create function cpi_checkpoint_private.read_checkpoint() returns jsonb
language sql security definer set search_path=pg_catalog as $$
 select jsonb_build_object('generation',generation,'keyFingerprint',key_fingerprint,'enabled',enabled,
 'reservedThrough',reserved,'committedThrough',committed,'envelopeDigest',digest)
 from cpi_checkpoint_private.state where singleton
$$;
-- No attempt token in the common read result.
alter function cpi_checkpoint_private.read_checkpoint() owner to cpi_checkpoint_owner;
alter function cpi_checkpoint_private.begin_attempt(bigint,text,bigint,text) owner to cpi_checkpoint_owner;
alter function cpi_checkpoint_private.reserve(bigint,text,bigint,text,uuid) owner to cpi_checkpoint_owner;
alter function cpi_checkpoint_private.finalize(bigint,text,bigint,text,text,uuid) owner to cpi_checkpoint_owner;
alter function cpi_checkpoint_private.acknowledge(bigint,text,bigint,text,uuid) owner to cpi_checkpoint_owner;
alter function cpi_checkpoint_private.begin_attempt(bigint,text,bigint,text) security definer;
alter function cpi_checkpoint_private.reserve(bigint,text,bigint,text,uuid) security definer;
alter function cpi_checkpoint_private.finalize(bigint,text,bigint,text,text,uuid) security definer;
alter function cpi_checkpoint_private.acknowledge(bigint,text,bigint,text,uuid) security definer;
revoke all on schema cpi_checkpoint_private from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier;
revoke all on cpi_checkpoint_private.state from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier;
revoke all on all functions in schema cpi_checkpoint_private from public,anon,authenticated,service_role,cpi_checkpoint_publisher,cpi_checkpoint_verifier;
grant usage on schema cpi_checkpoint_private to cpi_checkpoint_publisher,cpi_checkpoint_verifier;
grant execute on function cpi_checkpoint_private.read_checkpoint() to cpi_checkpoint_publisher,cpi_checkpoint_verifier;
grant execute on function cpi_checkpoint_private.begin_attempt(bigint,text,bigint,text),cpi_checkpoint_private.reserve(bigint,text,bigint,text,uuid) to cpi_checkpoint_publisher;
grant execute on function cpi_checkpoint_private.finalize(bigint,text,bigint,text,text,uuid),cpi_checkpoint_private.acknowledge(bigint,text,bigint,text,uuid) to cpi_checkpoint_verifier;
commit;
