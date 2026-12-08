\set ON_ERROR_STOP on
-- disposable fixture for pg_net, never calls real endpoints
create schema net;
create sequence net.requests;
create table net._http_response(id bigint,status_code integer,content text,timed_out boolean,error_msg text,created timestamptz default now());
create table net.request_fixture(id bigint,url text);
create function net.http_get(url text,params jsonb default '{}'::jsonb,headers jsonb default '{}'::jsonb,timeout_milliseconds int default 2000) returns bigint language plpgsql as $$declare n bigint; begin n:=nextval('net.requests'); insert into net.request_fixture values(n,url); return n;end$$;
\ir server-monitor-provider-collector-candidate.sql
select cpi_monitor_private.poll_providers();
do $$ begin if (select count(*) from net.request_fixture)<>4 then raise exception 'initial poll count';end if;end$$;
select cpi_monitor_private.poll_providers();
do $$ begin if (select count(*) from net.request_fixture)<>4 then raise exception 'duplicate outstanding poll';end if;end$$;
insert into net._http_response(id,status_code,content,timed_out)
select request_id,200,'{"status":{"indicator":"none"},"incidents":[],"scheduled_maintenances":[{"id":"m1","name":"test window","status":"scheduled","impact":"maintenance"}]}',false from cpi_monitor_private.provider_poll where provider='Supabase';
select cpi_monitor_private.poll_providers();
do $$ begin
if (select count(*) from cpi_monitor_private.provider_alert)<>1 then raise exception 'notice capture';end if;
if (select count(*) from net.request_fixture)<>5 then raise exception 'bounded repoll';end if;
if has_schema_privilege('authenticated','cpi_monitor_private','usage') or has_function_privilege('anon','cpi_monitor_private.poll_providers()','execute') then raise exception 'permission leak';end if;
end$$;
select cpi_monitor_private.ingest_provider('Supabase','{"status":{"indicator":"none"},"scheduled_maintenances":[]}',now()+interval '20 minutes');
do $$ begin if (select indicator from cpi_monitor_private.provider_poll where provider='Supabase')<>'unknown' or exists(select 1 from cpi_monitor_private.provider_alert where resolved_at is not null) then raise exception 'partial feed false recovery';end if;end$$;
select cpi_monitor_private.ingest_provider('Supabase','{"status":{"indicator":"none"},"incidents":[],"scheduled_maintenances":[]}',now()+interval '21 minutes');
do $$ begin if not exists(select 1 from cpi_monitor_private.provider_alert where resolved_at is not null) then raise exception 'complete feed recovery missing';end if;end$$;
