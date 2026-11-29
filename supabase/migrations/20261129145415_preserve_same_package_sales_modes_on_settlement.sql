-- Preserve only the already-approved sales mode selection on same-package paid conversion.
-- CUSTOM metadata semantics, package switches, existing IT denials and payment checks stay unchanged.
-- Fail closed on unexpected function drift; preserve existing function owner and EXECUTE grants.
DO $migration$
DECLARE
  v_definition text := pg_get_functiondef('public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text)'::regprocedure);
  v_old constant text := $old$(case when lower(v_package.code)='custom' and v_contract.package_id=v_package.id
        then coalesce(v_contract.metadata,'{}'::jsonb) else '{}'::jsonb end)$old$;
  v_new constant text := $new$(case
        when lower(v_package.code)='custom' and v_contract.package_id=v_package.id
          then coalesce(v_contract.metadata,'{}'::jsonb)
        when v_contract.package_id=v_package.id
          and jsonb_typeof(v_contract.metadata->'sales_modes')='object'
          then jsonb_build_object('sales_modes',v_contract.metadata->'sales_modes')
        else '{}'::jsonb
      end)$new$;
BEGIN
  IF strpos(v_definition, v_new) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_definition)-length(replace(v_definition,v_old,''))) <> length(v_old) THEN
    RAISE EXCEPTION 'settlement_sales_modes_patch_unexpected_definition';
  END IF;
  EXECUTE replace(v_definition,v_old,v_new);
END;
$migration$;
