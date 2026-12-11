-- IT237 P2: restore existing authorized IT Support trial date editing.
-- Original registered migration remains byte-identical. No data mutation.
begin;
do $patch$
declare
  d text:=pg_get_functiondef('public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text)'::regprocedure);
  old_pred text:=$old$u.platform_role::text='it_admin'$old$;
  new_pred text:=$new$u.platform_role::text in ('it_admin','it_support')$new$;
  old_decl text:='  v_status text;';
  new_decl text:=E'  v_status text;\n  v_actor_role text;';
  old_guard text:=$old$  if current_user<>'service_role' or not exists(
    select 1 from public.users_profiles u where u.id=p_actor
      and u.platform_role::text='it_admin' and u.is_active and u.archived_at is null
  ) then raise exception 'trial_correction_forbidden'; end if;$old$;
  new_guard text:=$new$  if current_user<>'service_role' then raise exception 'trial_correction_forbidden'; end if;
  select u.platform_role::text into v_actor_role from public.users_profiles u where u.id=p_actor
    and u.platform_role::text in ('it_admin','it_support') and u.is_active and u.archived_at is null;
  if not found then raise exception 'trial_correction_forbidden'; end if;$new$;
  old_audit text:=$old$values(p_tenant,p_actor,'it_admin','trial_contract_dates_atomically_corrected'$old$;
  new_audit text:=$new$values(p_tenant,p_actor,v_actor_role,'trial_contract_dates_atomically_corrected'$new$;
  old_role text:=$old$p_actor,'it_admin','it_admin','tenant_subscription_contracts'$old$;
  new_role text:=$new$p_actor,v_actor_role,'it_admin','tenant_subscription_contracts'$new$;
begin
  if strpos(d,new_guard)>0 and strpos(d,new_audit)>0 and strpos(d,new_role)>0 then return; end if;
  if (length(d)-length(replace(d,old_guard,'')))<>length(old_guard)
    or (length(d)-length(replace(d,old_decl,'')))<>length(old_decl)
    or (length(d)-length(replace(d,old_audit,'')))<>length(old_audit)
    or (length(d)-length(replace(d,old_role,'')))<>length(old_role)
    or strpos(d,old_pred)=0 then raise exception 'it237_p2_unexpected_function_definition'; end if;
  execute replace(replace(replace(replace(d,old_guard,new_guard),old_decl,new_decl),old_audit,new_audit),old_role,new_role);
end $patch$;
revoke all on function public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.it_correct_trial_contract_dates_v1(uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,text) to service_role;
commit;
