-- Disposable fixture only. Activation must be coordinated against the frozen external anchor.
begin;
alter table cpi_health_private.replay_state add column active_key_fingerprint text;
create role cpi_health_generation_two nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create function cpi_health_private.stage_generation_two(new_key text,seq bigint)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new_key is null or new_key !~ '^[a-f0-9]{64}$' then return false; end if;
 update cpi_health_private.replay_state set generation=2,active_key_fingerprint=new_key
 where singleton and generation=1 and not writes_enabled and allocated=seq and accepted=seq;
 return found;
end
$$;
create function cpi_health_private.enable_generation_two(new_key text,seq bigint)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 update cpi_health_private.replay_state set writes_enabled=true
 where singleton and generation=2 and not writes_enabled and active_key_fingerprint=new_key and allocated=seq and accepted=seq;
 return found;
end
$$;
alter function cpi_health_private.stage_generation_two(text,bigint) owner to cpi_health_store_owner;
alter function cpi_health_private.enable_generation_two(text,bigint) owner to cpi_health_store_owner;
revoke all on function cpi_health_private.stage_generation_two(text,bigint),cpi_health_private.enable_generation_two(text,bigint) from public,anon,authenticated,service_role,cpi_health_worker,cpi_health_checkpoint_reader,cpi_health_generation_one;
grant execute on function cpi_health_private.stage_generation_two(text,bigint),cpi_health_private.enable_generation_two(text,bigint) to cpi_health_rotation_admin;
revoke execute on function cpi_health_private.allocate_generation(bigint,bigint),cpi_health_private.persist_generation(bigint,bigint,jsonb) from cpi_health_generation_one;
create or replace function cpi_health_private.allocate_generation(g bigint,expected bigint) returns bigint
language plpgsql security definer set search_path=pg_catalog as $$
declare result bigint;
begin
 if session_user<>'cpi_health_generation_two' or g is distinct from 2 then return null; end if;
 update cpi_health_private.replay_state set allocated=allocated+1
 where singleton and writes_enabled and generation=g and allocated=expected and accepted=expected and allocated<9007199254740991 returning allocated into result;
 return result;
end
$$;
create or replace function cpi_health_private.persist_generation(g bigint,seq bigint,envelope jsonb) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if session_user<>'cpi_health_generation_two' or g is distinct from 2 then return false; end if;
 perform 1 from cpi_health_private.replay_state where singleton and writes_enabled and generation=g and allocated=seq and accepted=seq-1 for update;
 if not found then return false; end if;
 return cpi_health_private.persist_verified_envelope(seq,envelope);
end
$$;
grant usage on schema cpi_health_private to cpi_health_generation_two;
grant execute on function cpi_health_private.allocate_generation(bigint,bigint),cpi_health_private.persist_generation(bigint,bigint,jsonb),cpi_health_private.read_committed() to cpi_health_generation_two;
commit;
