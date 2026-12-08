-- Review candidate only. No job is installed by this script.
-- Use CpiPOS-001 only (pg_net already installed); no customer data or secrets.
begin;
create schema if not exists cpi_provider_private;
revoke all on schema cpi_provider_private from public, anon, authenticated, service_role;
create table if not exists cpi_provider_private.provider_poll (
 provider text primary key check(provider in ('Supabase','Vercel','GitHub','Cloudflare')),
 request_id bigint unique, requested_at timestamptz, checked_at timestamptz,
 indicator text not null default 'unknown' check(indicator in ('none','minor','major','critical','maintenance','unknown')),
 feed_complete boolean not null default false
);
insert into cpi_provider_private.provider_poll(provider) values ('Supabase'),('Vercel'),('GitHub'),('Cloudflare') on conflict do nothing;
create table if not exists cpi_provider_private.provider_alert (
 provider text not null references cpi_provider_private.provider_poll(provider),
 kind text not null check(kind in ('incident','maintenance')),
 notice_id text not null check(length(notice_id) between 1 and 200),
 title text not null, state text not null, impact text not null,
 first_seen timestamptz not null, last_seen timestamptz not null,
 resolved_at timestamptz, detail text not null default '',
 scheduled_for text, scheduled_until text,
 primary key(provider,kind,notice_id)
);
alter table cpi_provider_private.provider_poll enable row level security;
alter table cpi_provider_private.provider_alert enable row level security;
revoke all on cpi_provider_private.provider_poll,cpi_provider_private.provider_alert from public,anon,authenticated,service_role;

create or replace function cpi_provider_private.ingest_provider(p_provider text,p_payload jsonb,p_checked timestamptz)
returns void language plpgsql security invoker set search_path=pg_catalog as $$
declare k text; entries jsonb; item jsonb; i text; s text; n text; complete boolean; v_indicator text;
begin
 if p_checked is null then return; end if;
 perform 1 from cpi_provider_private.provider_poll where provider=p_provider and (checked_at is null or checked_at < p_checked) for update;
 if not found then return; end if;
 v_indicator:=coalesce(p_payload->'status'->>'indicator','unknown');
 if v_indicator not in ('none','minor','major','critical','maintenance') then v_indicator:='unknown'; end if;
 complete:=coalesce(jsonb_typeof(p_payload->'incidents')='array' and jsonb_typeof(p_payload->'scheduled_maintenances')='array',false);
 if not complete and v_indicator='none' then v_indicator:='unknown'; end if;
 update cpi_provider_private.provider_poll set checked_at=p_checked,indicator=v_indicator,feed_complete=complete where provider=p_provider;
 foreach k in array array['incident','maintenance'] loop
  entries:=case when k='incident' then p_payload->'incidents' else p_payload->'scheduled_maintenances' end;
  if jsonb_typeof(entries) is distinct from 'array' then continue; end if;
  for item in select value from jsonb_array_elements(entries) limit 100 loop
   if jsonb_typeof(item) is distinct from 'object' then continue; end if;
   i:=item->>'id'; s:=item->>'status'; n:=item->>'name';
   if i is null or length(i) not between 1 and 200 or coalesce(s,'')='' or coalesce(n,'')='' then continue; end if;
   if s in ('resolved','completed','postmortem') then
    update cpi_provider_private.provider_alert set resolved_at=coalesce(resolved_at,p_checked),state=s,last_seen=p_checked where provider=p_provider and kind=k and notice_id=i;
    continue;
   end if;
   insert into cpi_provider_private.provider_alert(provider,kind,notice_id,title,state,impact,first_seen,last_seen,detail,scheduled_for,scheduled_until)
   values(p_provider,k,i,left(n,300),left(s,80),left(coalesce(item->>'impact','unknown'),80),p_checked,p_checked,
    left(coalesce(item->'incident_updates'->0->>'body',''),1200),left(item->>'scheduled_for',80),left(item->>'scheduled_until',80))
   on conflict(provider,kind,notice_id) do update set title=excluded.title,state=excluded.state,impact=excluded.impact,last_seen=excluded.last_seen,resolved_at=null,detail=excluded.detail,scheduled_for=excluded.scheduled_for,scheduled_until=excluded.scheduled_until;
  end loop;
  -- A complete bounded list may omit closed incidents. Do not resolve from partial/truncated lists.
  -- Allow closure only after at least 10 minutes since last seen on a complete list.
  if complete and v_indicator<>'unknown' and jsonb_array_length(entries)<=100 and not exists(select 1 from jsonb_array_elements(entries) e where jsonb_typeof(e) is distinct from 'object' or coalesce(e->>'id','')='' or coalesce(e->>'status','')='') then
   update cpi_provider_private.provider_alert a set resolved_at=p_checked,state='no_longer_listed'
   where a.provider=p_provider and a.kind=k and a.resolved_at is null and a.last_seen<=p_checked-interval '10 minutes'
     and not exists(select 1 from jsonb_array_elements(entries) e where e->>'id'=a.notice_id);
  end if;
 end loop;
 delete from cpi_provider_private.provider_alert where resolved_at<now()-interval '90 days';
end $$;

create or replace function cpi_provider_private.poll_providers()
returns void language plpgsql security invoker set search_path=pg_catalog as $$
declare p record; r record; endpoint text; body jsonb;
begin
 if not pg_try_advisory_xact_lock(981204239) then return; end if;
 for p in select * from cpi_provider_private.provider_poll for update loop
  endpoint:=case p.provider when 'Supabase' then 'https://status.supabase.com/api/v2/summary.json' when 'Vercel' then 'https://www.vercel-status.com/api/v2/summary.json' when 'GitHub' then 'https://www.githubstatus.com/api/v2/summary.json' when 'Cloudflare' then 'https://www.cloudflarestatus.com/api/v2/summary.json' end;
  if p.request_id is not null then
   select * into r from net._http_response where id=p.request_id order by created desc limit 1;
   if found then
    body:=null;
    if r.status_code=200 and not coalesce(r.timed_out,false) and r.error_msg is null and r.created>=p.requested_at and r.created>=now()-interval '15 minutes' and octet_length(r.content)<=1000000 then
      begin body:=r.content::jsonb; exception when invalid_text_representation then body:=null; end;
    end if;
    perform cpi_provider_private.ingest_provider(p.provider,body,case when body is null then now() else r.created end);
   elsif p.requested_at>now()-interval '15 minutes' then
    continue;
   else
    perform cpi_provider_private.ingest_provider(p.provider,null,now());
   end if;
  end if;
  update cpi_provider_private.provider_poll set request_id=net.http_get(url:=endpoint,headers:='{"accept":"application/json"}'::jsonb,timeout_milliseconds:=5000),requested_at=now() where provider=p.provider;
 end loop;
end $$;
revoke all on function cpi_provider_private.ingest_provider(text,jsonb,timestamptz),cpi_provider_private.poll_providers() from public,anon,authenticated,service_role;
-- Read-only service role bridge; this separate schema never grants access to capacity samples.
grant usage on schema cpi_provider_private to service_role;
grant select on cpi_provider_private.provider_poll,cpi_provider_private.provider_alert to service_role;
drop policy if exists provider_poll_service_read on cpi_provider_private.provider_poll;
create policy provider_poll_service_read on cpi_provider_private.provider_poll for select to service_role using (true);
drop policy if exists provider_alert_service_read on cpi_provider_private.provider_alert;
create policy provider_alert_service_read on cpi_provider_private.provider_alert for select to service_role using (true);
create or replace function public.get_it_provider_alert_registry()
returns jsonb language sql stable security invoker set search_path=pg_catalog as $registry$
 select jsonb_build_object(
 'providers',(select coalesce(jsonb_agg(jsonb_build_object('provider',provider,'checked_at',checked_at,'indicator',indicator,'feed_complete',feed_complete) order by provider),'[]'::jsonb) from cpi_provider_private.provider_poll),
 'open_count',(select count(*) from cpi_provider_private.provider_alert where resolved_at is null),
 'notices',(select coalesce(jsonb_agg(to_jsonb(a) order by (a.resolved_at is null) desc,a.last_seen desc,a.provider,a.kind,a.notice_id),'[]'::jsonb)
 from (select provider,kind,notice_id,title,state,impact,first_seen,last_seen,resolved_at,detail,scheduled_for,scheduled_until
 from cpi_provider_private.provider_alert order by (resolved_at is null) desc,last_seen desc,provider,kind,notice_id limit 60) a)
 );
$registry$;
revoke all on function public.get_it_provider_alert_registry() from public,anon,authenticated;
grant execute on function public.get_it_provider_alert_registry() to service_role;
commit;
-- Activation only after isolated test, reviewed migration, verified live runtime and explicit release gate:
-- select cron.schedule('cpi-provider-poll','*/5 * * * *','select cpi_provider_private.poll_providers();');
-- Rollback: select cron.unschedule('cpi-provider-poll');
-- No direct browser access. A separate guarded bridge must expose bounded summaries.
