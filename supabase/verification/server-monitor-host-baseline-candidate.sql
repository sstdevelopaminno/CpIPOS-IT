-- Review candidate only. No Production change or scheduling performed.
begin;
create schema if not exists cpi_host_sample_private;
revoke all on schema cpi_host_sample_private from public,anon,authenticated,service_role;
create table if not exists cpi_host_sample_private.baseline (
 project_ref text primary key check(project_ref in ('deejlitaivfnsbwqdugy','wznixoeezgyhtwurcswb')),
 sample_ms bigint not null,
 snapshot jsonb not null check(octet_length(snapshot::text)<=131072)
);
alter table cpi_host_sample_private.baseline enable row level security;
revoke all on cpi_host_sample_private.baseline from public,anon,authenticated,service_role;
grant usage on schema cpi_host_sample_private to service_role;
grant select,insert,update on cpi_host_sample_private.baseline to service_role;
drop policy if exists baseline_server_only on cpi_host_sample_private.baseline;
create policy baseline_server_only on cpi_host_sample_private.baseline for all to service_role using(true) with check(true);
create or replace function public.exchange_it_host_baseline(p_project_ref text,p_snapshot jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $baseline$
declare stamp bigint; old_row cpi_host_sample_private.baseline%rowtype;
begin
 if p_project_ref is null or p_project_ref not in ('deejlitaivfnsbwqdugy','wznixoeezgyhtwurcswb') or p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or octet_length(p_snapshot::text)>131072 then
  raise exception 'invalid baseline' using errcode='22023';
 end if;
 if coalesce(p_snapshot->>'at','') !~ '^[0-9]{13}$' or jsonb_typeof(p_snapshot->'boot') is distinct from 'object' or jsonb_typeof(p_snapshot->'cpu') is distinct from 'array' or jsonb_typeof(p_snapshot->'read') is distinct from 'array' or jsonb_typeof(p_snapshot->'write') is distinct from 'array' then
  raise exception 'invalid snapshot shape' using errcode='22023';
 end if;
 if jsonb_array_length(p_snapshot->'cpu')>1024 or jsonb_array_length(p_snapshot->'read')>1024 or jsonb_array_length(p_snapshot->'write')>1024 then raise exception 'too many series' using errcode='22023';end if;
 stamp:=(p_snapshot->>'at')::bigint;
 if stamp < extract(epoch from clock_timestamp())*1000-120000 or stamp > extract(epoch from clock_timestamp())*1000+30000 then raise exception 'sample clock out of bounds' using errcode='22023';end if;
 -- Per-project serialization, including first insert. Never overwrite with older data.
 perform pg_advisory_xact_lock(239202612,case p_project_ref when 'deejlitaivfnsbwqdugy' then 1 else 2 end);
 select * into old_row from cpi_host_sample_private.baseline where project_ref=p_project_ref for update;
 if found and stamp-old_row.sample_ms<45000 then return null;end if;
 insert into cpi_host_sample_private.baseline(project_ref,sample_ms,snapshot) values(p_project_ref,stamp,p_snapshot)
 on conflict(project_ref) do update set sample_ms=excluded.sample_ms,snapshot=excluded.snapshot;
 if old_row.sample_ms is null or stamp-old_row.sample_ms>180000 then return null;end if;
 return old_row.snapshot;
end $baseline$;
revoke all on function public.exchange_it_host_baseline(text,jsonb) from public,anon,authenticated;
grant execute on function public.exchange_it_host_baseline(text,jsonb) to service_role;
commit;
-- Two bounded baseline rows total; not historical samples or a scheduled collector.
