\set ON_ERROR_STOP on
-- Disposable PostgreSQL 17 only. No production credentials or connections.
create role anon;
create role authenticated;
create role service_role;
create schema storage;
create table storage.objects(id integer primary key, metadata jsonb);
insert into storage.objects values (1,'{"size":123}'),(2,'{"size":456}');
\ir server-monitor-capacity-candidate.sql
select cpi_monitor_private.collect_capacity();
select cpi_monitor_private.collect_capacity();
do $$
declare payload jsonb;
begin
  if (select count(*) from cpi_monitor_private.capacity_samples) <> 1 then raise exception 'hourly idempotency failed'; end if;
  if (select storage_bytes from cpi_monitor_private.capacity_samples) <> 579 then raise exception 'storage bytes wrong'; end if;
  if has_function_privilege('anon','public.get_it_database_metrics()','execute') or has_function_privilege('authenticated','public.get_it_database_metrics()','execute') then raise exception 'RPC exposed'; end if;
  if not has_function_privilege('service_role','public.get_it_database_metrics()','execute') then raise exception 'service role RPC unavailable'; end if;
  if has_schema_privilege('service_role','cpi_monitor_private','usage') then raise exception 'private schema exposed'; end if;
  if not (select relrowsecurity from pg_class where oid='cpi_monitor_private.capacity_samples'::regclass) then raise exception 'RLS missing'; end if;
  payload:=public.get_it_database_metrics();
  if (payload->'resources'->>'storage_bytes')::bigint <>579 or jsonb_array_length(payload->'resources'->'history')<>1 then raise exception 'RPC resources invalid'; end if;
end $$;
insert into storage.objects values(3,'{}');
select cpi_monitor_private.collect_capacity();
do $$ begin
if (select storage_bytes from cpi_monitor_private.capacity_samples) is not null then raise exception 'unknown size incorrectly reported as zero'; end if;
end $$;
set role service_role;
select public.get_it_database_metrics()->'resources'->'history';
reset role;
