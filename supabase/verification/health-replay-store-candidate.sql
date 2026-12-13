-- CANDIDATE ONLY: isolated fixture; not a production migration.
-- Single trusted publisher, dedicated private schema; no API exposure.
begin;
create schema cpi_health_private;
revoke all on schema cpi_health_private from public,anon,authenticated,service_role;
create table cpi_health_private.replay_state (
 singleton boolean primary key default true check(singleton),
 allocated bigint not null default 0 check(allocated between 0 and 9007199254740991),
 accepted bigint not null default 0 check(accepted between 0 and allocated)
);
alter table cpi_health_private.replay_state enable row level security;
revoke all on cpi_health_private.replay_state from public,anon,authenticated,service_role;
insert into cpi_health_private.replay_state(singleton) values(true);
-- Only a separately approved internal database owner/worker may execute these.
-- The functions are invoker security; caller must have the underlying privileges.
create function cpi_health_private.allocate_sequence() returns bigint
language plpgsql security invoker set search_path=pg_catalog as $$
declare result bigint;
begin
 update cpi_health_private.replay_state set allocated=allocated+1
 where singleton and allocated<9007199254740991 returning allocated into result;
 if result is null then raise exception 'CPI_SEQUENCE_UNAVAILABLE'; end if;
 return result;
end
$$;
create function cpi_health_private.accept_sequence(candidate bigint) returns boolean
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if candidate is null or candidate<=0 or candidate>9007199254740991 then return false; end if;
 update cpi_health_private.replay_state set accepted=candidate
 where singleton and candidate>accepted and candidate<=allocated;
 return found;
end
$$;
revoke all on function cpi_health_private.allocate_sequence() from public,anon,authenticated,service_role;
revoke all on function cpi_health_private.accept_sequence(bigint) from public,anon,authenticated,service_role;
commit;
