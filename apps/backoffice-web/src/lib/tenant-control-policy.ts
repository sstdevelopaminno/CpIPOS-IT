import { ItAdminGuardError, type ItAdminContext } from "@/lib/it-admin-guard";
export type TenantControlAction =
  | "update_profile"
  | "create_branch"
  | "update_branch"
  | "update_contract"
  | "grant_promo_extension"
  | "update_custom_package_terms"
  | "apply_custom_provisioning_limits"
  | "approve_custom_terms_draft"
  | "approve_custom_package_request"
  | "prepare_paid_package"
  | "change_package"
  | "set_it_test_mode"
  | "update_sales_modes"
  | "suspend_package"
  | "resume_package"
  | "cancel_subscription"
  | "deactivate_store"
  | "reactivate_store"
  | "delete_store";

export function requireAction(raw: unknown): TenantControlAction {
  if (typeof raw !== "string") throw new ItAdminGuardError("invalid_tenant_action", "Unknown tenant control action.", 422);
  const action = raw as TenantControlAction;
  const allowed: TenantControlAction[] = [
    "update_profile",
    "create_branch",
    "update_branch",
    "update_contract",
    "grant_promo_extension",
    "update_custom_package_terms",
    "apply_custom_provisioning_limits",
    "approve_custom_terms_draft",
    "approve_custom_package_request",
    "prepare_paid_package",
    "change_package",
    "set_it_test_mode",
    "update_sales_modes",
    "suspend_package",
    "resume_package",
    "cancel_subscription",
    "deactivate_store",
    "reactivate_store",
    "delete_store"
  ];
  if (!allowed.includes(action)) {
    throw new ItAdminGuardError("invalid_tenant_action", "Unknown tenant control action.", 422);
  }
  return action;
}

export function authorizeTenantAction(context: Pick<ItAdminContext,"auth"|"profile">, raw:unknown):TenantControlAction {
 const action=requireAction(raw);
 const role=context.auth.platformRole, current=context.profile.platform_role;
 if(context.profile.is_active!==true || context.profile.archived_at !== null || !["it_admin","it_support"].includes(String(role)) || !["it_admin","it_support"].includes(String(current)))throw new ItAdminGuardError("forbidden","Current IT privileges are required.",403);
 const permitted: ReadonlySet<TenantControlAction> = new Set<TenantControlAction>([
 "update_profile","create_branch","update_branch","update_contract","grant_promo_extension","update_custom_package_terms","apply_custom_provisioning_limits","approve_custom_terms_draft","approve_custom_package_request","prepare_paid_package","change_package","set_it_test_mode","update_sales_modes","suspend_package","resume_package","cancel_subscription","deactivate_store","reactivate_store",
 ...(role==="it_support"&&current==="it_support"?["delete_store" as const]:[])
 ]);
 if(!permitted.has(action))throw new ItAdminGuardError("tenant_delete_it_support_required","Only IT Support may finalize a permanent deletion.",403);
 return action;
}
