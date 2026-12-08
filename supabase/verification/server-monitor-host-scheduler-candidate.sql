-- Candidate only. Does not enable any Cron job or contact external endpoints.
begin;
create schema if not exists cpi_host_scheduler_private;
revoke all on schema cpi_host_scheduler_private from public,anon,authenticated,service_role;
create table if not exists cpi_host_scheduler_private.state (
 id boolean primary key default true check(id),
 claimed_ms bigint not null default 0,
 published_ms bigint,
 published_at timestamptz,
 reading jsonb check(octet_length(reading::text)<=32768)
);
insert into cpi_host_scheduler_private.state(id) values(true) on conflict do nothing;
alter table cpi_host_scheduler_private.state enable row level security;
revoke all on cpi_host_scheduler_private.state from public,anon,authenticated,service_role;
grant usage on schema cpi_host_scheduler_private to service_role;
grant select,update on cpi_host_scheduler_private.state to service_role;
drop policy if exists scheduler_server on cpi_host_scheduler_private.state;
create policy scheduler_server on cpi_host_scheduler_private.state for all to service_role using(true) with check(true);
create or replace function public.claim_it_host_scheduler(p_stamp bigint)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $claim$
declare changed integer;
begin
 if p_stamp is null or mod(p_stamp,60000)<>0 or p_stamp<extract(epoch from clock_timestamp())*1000-90000 or p_stamp>extract(epoch from clock_timestamp())*1000+5000 then return false;end if;
 update cpi_host_scheduler_private.state set claimed_ms=p_stamp where id and claimed_ms<p_stamp;
 get diagnostics changed=row_count;
 return changed=1;
end $claim$;
create or replace function public.publish_it_host_scheduler(p_stamp bigint,p_reading jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $publish$
declare changed integer;
begin
 if p_stamp is null or p_reading is null or jsonb_typeof(p_reading)<>'object' or octet_length(p_reading::text)>32768 or jsonb_typeof(p_reading->'projects') is distinct from 'array' then return false;end if;
 if jsonb_array_length(p_reading->'projects')<>2 then return false;end if;
 if p_stamp<extract(epoch from clock_timestamp())*1000-120000 or p_stamp>extract(epoch from clock_timestamp())*1000+5000 then return false;end if;
 update cpi_host_scheduler_private.state set published_ms=p_stamp,published_at=clock_timestamp(),reading=p_reading where id and claimed_ms=p_stamp and (published_ms is null or published_ms<p_stamp);
 get diagnostics changed=row_count;
 return changed=1;
end $publish$;
create or replace function public.read_it_host_scheduler()
returns jsonb language sql stable security invoker set search_path=pg_catalog as $reading$
 select reading from cpi_host_scheduler_private.state where id and published_at>=now()-interval '150 seconds' and published_at<=now()+interval '5 seconds';
$reading$;
revoke all on function public.claim_it_host_scheduler(bigint),public.publish_it_host_scheduler(bigint,jsonb),public.read_it_host_scheduler() from public,anon,authenticated;
grant execute on function public.claim_it_host_scheduler(bigint),public.publish_it_host_scheduler(bigint,jsonb),public.read_it_host_scheduler() to service_role;
commit;
