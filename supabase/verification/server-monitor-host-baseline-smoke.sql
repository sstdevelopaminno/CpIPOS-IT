\set ON_ERROR_STOP on
\ir server-monitor-host-baseline-candidate.sql
do $test$
begin
 if has_function_privilege('anon','public.exchange_it_host_baseline(text,jsonb)','execute') or has_function_privilege('authenticated','public.exchange_it_host_baseline(text,jsonb)','execute') then raise exception 'public execute leak';end if;
 if has_schema_privilege('authenticated','cpi_host_sample_private','usage') or has_table_privilege('service_role','cpi_host_sample_private.baseline','delete') then raise exception 'excess privilege';end if;
end $test$;
set role service_role;
do $test$
declare t bigint:=floor(extract(epoch from clock_timestamp())*1000)::bigint; a jsonb;b jsonb; result jsonb;
begin
 a:=jsonb_build_object('at',t-60000,'boot',jsonb_build_object('value',100),'cpu','[]'::jsonb,'read','[]'::jsonb,'write','[]'::jsonb);
 b:=jsonb_set(a,'{at}',to_jsonb(t));
 if public.exchange_it_host_baseline('deejlitaivfnsbwqdugy',a) is not null then raise exception 'first sample must return null';end if;
 result:=public.exchange_it_host_baseline('deejlitaivfnsbwqdugy',b);
 if result is distinct from a then raise exception 'durable baseline mismatch';end if;
 if public.exchange_it_host_baseline('deejlitaivfnsbwqdugy',a) is not null then raise exception 'out of order sample accepted';end if;
 if (select sample_ms from cpi_host_sample_private.baseline where project_ref='deejlitaivfnsbwqdugy')<>t then raise exception 'older sample overwrote baseline';end if;
 if public.exchange_it_host_baseline('wznixoeezgyhtwurcswb',b) is not null then raise exception 'cross project baseline leak';end if;
 if (select count(*) from cpi_host_sample_private.baseline)<>2 then raise exception 'unbounded rows';end if;
 begin perform public.exchange_it_host_baseline('not-allowed',b);raise exception 'invalid project accepted';exception when invalid_parameter_value then null;end;
end $test$;
reset role;
