-- Forward overlay for P1; original registered migrations remain unchanged.
begin;
do $patch$
declare
 d text:=pg_get_functiondef('public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text)'::regprocedure);
 a text:=$old$    set started_at=p_start,ended_at=p_end,updated_at=v_now,
      metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('last_trial_date_correction',jsonb_build_object('reason',v_reason,'corrected_at',v_now,'corrected_by',p_actor))
    where id=c.id and tenant_id=p_tenant;$old$;
 b text:=$new$    set started_at=p_start,ended_at=p_end,updated_at=v_now
    where id=c.id and tenant_id=p_tenant;
  -- Audit reason is already stored in audit_logs. Never touch metadata:
  -- the CUSTOM capacity trigger is registered on UPDATE OF metadata.
  if not exists(select 1 from public.tenant_subscription_contracts x
    where x.id=c.id and x.tenant_id=p_tenant
    and x.started_at=p_start and x.ended_at=p_end
    and (to_jsonb(x)-array['started_at','ended_at','updated_at'])
      =(to_jsonb(c)-array['started_at','ended_at','updated_at']))
  then raise exception 'trial_contract_entitlement_mutation'; end if;$new$;
begin
 if strpos(d,b)>0 then return; end if;
 if (length(d)-length(replace(d,a,'')))<>length(a)
 or strpos(d,'v_actor_role text;')=0 then raise exception 'it237_p1_unexpected_function_definition'; end if;
 execute replace(d,a,b);
end $patch$;
revoke all on function public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text) to service_role;
commit;
