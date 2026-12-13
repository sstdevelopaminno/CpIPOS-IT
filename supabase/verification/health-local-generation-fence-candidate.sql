-- Isolated local write fence. Install only on a quiescent candidate store.
-- The old write functions are retained as private implementation details.
begin;
alter table cpi_health_private.replay_state add column generation bigint not null default 1 check(generation between 1 and 9007199254740991), add column writes_enabled boolean not null default false;
create role cpi_health_rotation_admin nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role cpi_health_generation_one nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
revoke execute on function cpi_health_private.allocate_sequence(),cpi_health_private.persist_verified_envelope(bigint,jsonb) from cpi_health_worker;
create function cpi_health_private.allocate_generation(g bigint,expected bigint) returns bigint
language plpgsql security definer set search_path=pg_catalog as $$
declare result bigint;
begin
 -- Bind to session identity, not a caller's generation argument alone.
 if session_user<>'cpi_health_generation_one' or g is distinct from 1 then return null; end if;
 update cpi_health_private.replay_state set allocated=allocated+1
 where singleton and writes_enabled and generation=g and allocated=expected and accepted=expected and allocated<9007199254740991
 returning allocated into result;
 return result;
end
$$;
create function cpi_health_private.persist_generation(g bigint,seq bigint,envelope jsonb) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if session_user<>'cpi_health_generation_one' or g is distinct from 1 then return false; end if;
 perform 1 from cpi_health_private.replay_state where singleton and writes_enabled and generation=g and allocated=seq and accepted=seq-1 for update;
 if not found then return false; end if;
 return cpi_health_private.persist_verified_envelope(seq,envelope);
end
$$;
create function cpi_health_private.freeze_generation(g bigint,seq bigint) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
begin
 update cpi_health_private.replay_state set writes_enabled=false
 where singleton and writes_enabled and generation=g and allocated=seq and accepted=seq;
 return found;
end
$$;
alter function cpi_health_private.allocate_generation(bigint,bigint) owner to cpi_health_store_owner;
alter function cpi_health_private.persist_generation(bigint,bigint,jsonb) owner to cpi_health_store_owner;
alter function cpi_health_private.freeze_generation(bigint,bigint) owner to cpi_health_store_owner;
revoke all on function cpi_health_private.allocate_generation(bigint,bigint),cpi_health_private.persist_generation(bigint,bigint,jsonb),cpi_health_private.freeze_generation(bigint,bigint) from public,anon,authenticated,service_role,cpi_health_worker,cpi_health_checkpoint_reader;
grant usage on schema cpi_health_private to cpi_health_generation_one,cpi_health_rotation_admin;
grant execute on function cpi_health_private.allocate_generation(bigint,bigint),cpi_health_private.persist_generation(bigint,bigint,jsonb),cpi_health_private.read_committed() to cpi_health_generation_one;
grant execute on function cpi_health_private.freeze_generation(bigint,bigint) to cpi_health_rotation_admin;
commit;
