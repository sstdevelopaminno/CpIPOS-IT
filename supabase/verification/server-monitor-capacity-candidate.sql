-- REVIEW CANDIDATE ONLY: run in isolated PostgreSQL/Supabase staging first.
-- Both project schemas have pg_cron and the same existing service-only metrics RPC.
-- No migration has been applied, and scheduling requires explicit release verification.
begin;
create schema if not exists cpi_monitor_private;
revoke all on schema cpi_monitor_private from public, anon, authenticated, service_role;
create table if not exists cpi_monitor_private.capacity_samples (
  sampled_hour timestamptz primary key,
  sampled_at timestamptz not null,
  cluster_bytes bigint not null check (cluster_bytes >= 0),
  storage_bytes bigint check (storage_bytes >= 0),
  storage_objects bigint not null check (storage_objects >= 0)
);
alter table cpi_monitor_private.capacity_samples enable row level security;
revoke all on table cpi_monitor_private.capacity_samples from public, anon, authenticated, service_role;
create or replace function cpi_monitor_private.collect_capacity()
returns void language sql security invoker set search_path = pg_catalog as $$
  insert into cpi_monitor_private.capacity_samples(sampled_hour,sampled_at,cluster_bytes,storage_bytes,storage_objects)
  select date_trunc('hour',now()),now(),
    (select coalesce(sum(pg_database_size(datname)),0)::bigint from pg_database),
    case when count(*) filter (where coalesce(metadata->>'size','') !~ '^[0-9]{1,18}$') = 0
      then coalesce(sum(case when metadata->>'size' ~ '^[0-9]{1,18}$' then (metadata->>'size')::bigint else 0 end),0)::bigint else null end,
    count(*)
  from storage.objects
  on conflict(sampled_hour) do update set sampled_at=excluded.sampled_at,cluster_bytes=excluded.cluster_bytes,storage_bytes=excluded.storage_bytes,storage_objects=excluded.storage_objects;
  delete from cpi_monitor_private.capacity_samples where sampled_hour < now()-interval '91 days';
$$;
revoke all on function cpi_monitor_private.collect_capacity() from public, anon, authenticated, service_role;
-- Preserve established RPC shape and permissions; only additive resource data.
create or replace function public.get_it_database_metrics()
returns jsonb language sql security definer set search_path = pg_catalog as $$
 with totals as (
 select pg_database_size(current_database())::bigint as database_bytes,coalesce(sum(n_live_tup),0)::bigint as estimated_rows,count(*)::integer as user_tables from pg_stat_user_tables
 ), connections as (
 select count(*)::integer as connections_total,count(*) filter(where state='active')::integer as connections_active from pg_stat_activity where datname=current_database()
 ), top_tables as (
 select coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',relname,'estimated_rows',n_live_tup,'total_bytes',total_bytes) order by total_bytes desc),'[]'::jsonb) as items
 from (select schemaname,relname,n_live_tup,pg_total_relation_size(relid)::bigint as total_bytes from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 8) ranked
 ), latest as (
 select * from cpi_monitor_private.capacity_samples order by sampled_hour desc limit 1
 ), daily as (
 select distinct on (date_trunc('day',sampled_hour at time zone 'Asia/Bangkok')) sampled_at,cluster_bytes
 from cpi_monitor_private.capacity_samples where sampled_at>=now()-interval '90 days'
 order by date_trunc('day',sampled_hour at time zone 'Asia/Bangkok'),sampled_at desc
 )
 select jsonb_build_object('database_bytes',totals.database_bytes,'estimated_rows',totals.estimated_rows,'user_tables',totals.user_tables,
 'connections_total',connections.connections_total,'connections_active',connections.connections_active,'top_tables',top_tables.items,'checked_at',now(),
 'resources',jsonb_build_object(
 'cluster_bytes',(select coalesce(sum(pg_database_size(datname)),0)::bigint from pg_database),
 'max_connections',current_setting('max_connections')::integer,
 'cluster_connections',(select count(*) from pg_stat_activity),
 'read_only',current_setting('default_transaction_read_only')='on',
 'storage_bytes',(select storage_bytes from latest),
 'storage_objects',(select storage_objects from latest),
 'storage_checked_at',(select sampled_at from latest),
 'history',(select coalesce(jsonb_agg(jsonb_build_object('at',sampled_at,'bytes',cluster_bytes) order by sampled_at),'[]'::jsonb) from daily)))
 from totals cross join connections cross join top_tables;
$$;
revoke all on function public.get_it_database_metrics() from public, anon, authenticated;
grant execute on function public.get_it_database_metrics() to service_role;
commit;
-- Explicit activation after staging verification on EACH project, as postgres:
-- select cpi_monitor_private.collect_capacity();
-- select cron.schedule('cpi-monitor-capacity-hourly','17 * * * *','select cpi_monitor_private.collect_capacity();');
-- rollback: select cron.unschedule('cpi-monitor-capacity-hourly'); restore previous RPC from audited baseline.
-- This collects only size/count statistics; no customer rows, names, payment or business data.
