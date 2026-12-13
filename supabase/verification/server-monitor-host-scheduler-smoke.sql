\set ON_ERROR_STOP on
\ir server-monitor-host-scheduler-candidate.sql
do $test$ begin
 if has_function_privilege('anon','public.claim_it_host_scheduler(bigint)','execute') or has_function_privilege('authenticated','public.read_it_host_scheduler()','execute') or has_function_privilege('authenticated','public.publish_it_host_scheduler(bigint,jsonb)','execute') then raise exception 'scheduler ACL exposure';end if;
 if has_table_privilege('service_role','cpi_host_scheduler_private.state','delete') then raise exception 'scheduler excess privilege';end if;
end $test$;
set role service_role;
do $test$
declare stamp bigint:=floor(extract(epoch from clock_timestamp())/60)::bigint*60000; payload jsonb:='{"plan":"free","projects":[{"name":"CpiPOS-001"},{"name":"CpiPOS-Communications"}]}';
begin
 if public.read_it_host_scheduler() is not null then raise exception 'unpublished reading exposed';end if;
 if not public.claim_it_host_scheduler(stamp) then raise exception 'first claim rejected';end if;
 if public.claim_it_host_scheduler(stamp) or public.claim_it_host_scheduler(stamp-60000) then raise exception 'replay accepted';end if;
 if public.publish_it_host_scheduler(stamp-60000,payload) then raise exception 'old publication accepted';end if;
 if not public.publish_it_host_scheduler(stamp,payload) then raise exception 'publication rejected';end if;
 if public.publish_it_host_scheduler(stamp,payload) then raise exception 'duplicate publication accepted';end if;
 if public.read_it_host_scheduler() is distinct from payload then raise exception 'readback mismatch';end if;
end $test$;
update cpi_host_scheduler_private.state set published_at=now()-interval '151 seconds';
do $test$ begin if public.read_it_host_scheduler() is not null then raise exception 'stale reading exposed';end if;end $test$;
reset role;
