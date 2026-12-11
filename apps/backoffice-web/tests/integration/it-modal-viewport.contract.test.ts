import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (file: string) => readFileSync(resolve(process.cwd(), "src/components/it-admin", file), "utf8");

describe("IT modal viewport and credential contracts", () => {
  const users = source("it-system-users-console.tsx");

  it("bounds the user dialog and keeps actions outside the scrollable body", () => {
    expect(users).toContain('aria-labelledby="it-user-dialog-title"');
    expect(users).toContain("max-h-[calc(100dvh-1rem)]");
    expect(users).toContain("min-h-0 flex-1 overflow-y-auto overscroll-contain");
    expect(users).toContain('<header className="flex shrink-0');
    expect(users).toContain('<footer className="flex shrink-0');
    expect(users.indexOf("void save()", users.indexOf("<footer"))).toBeGreaterThan(users.indexOf("<footer"));
  });

  it("does not submit credential changes without an explicit opt-in", () => {
    expect(users).toContain('password: editPassword ? form.password : ""');
    expect(users).toContain('security_pin: editPin ? form.security_pin : ""');
    expect(users).toContain("{editPassword ? <div");
    expect(users).toContain("{editPin ? <input");
    expect(users).toContain('type={showPassword ? "text" : "password"}');
    expect(users).toContain('autoComplete="new-password"');
    expect(users).toContain('setEditPassword(false); setEditPin(false); setShowPassword(false)');
    expect(users).toContain('name="it-support-avatar-url"');
  });

  it.each([
    "it-admin-devices-console.tsx",
    "it-admin-incidents-console.tsx",
    "tenant-notification-language-modal.tsx",
    "support-mail-console.tsx"
  ])("bounds identified sibling dialog: %s", (file) => {
    const code = source(file);
    expect(code).toContain("max-h-[calc(100dvh-2rem)]");
    expect(code).toContain("overflow-y-auto overscroll-contain");
  });

  it("removes fixed tenant control height and bounds provisioning dialogs", () => {
    const directory = source("tenant-directory-console.module.css");
    const provisioning = source("store-provisioning-console.module.css");
    expect(directory).not.toContain(".controlModal{min-height:620px}");
    expect(directory).toContain(".controlModal{min-height:0}");
    expect(directory).toContain("max-height:calc(100dvh - 44px)");
    expect(directory).toContain("max-height:calc(100dvh - 20px)");
    expect(provisioning).toMatch(/\.successDialog\s*\{[^}]*max-height: calc\(100dvh - 48px\);[^}]*overflow-y: auto;/);
  });
});


describe("IT credential server-side security contracts", () => {
  it("explicitly denies archived profiles even if marked active", () => {
    const guard = readFileSync(resolve(process.cwd(), "src/lib/it-admin-guard.ts"), "utf8");
    expect(guard).toContain("profileLookup.data.archived_at !== null");
  });
  it("marks the temporary-password creation response private and non-cacheable", () => {
    const route = readFileSync(resolve(process.cwd(), "src/app/api/it-admin/v1/it-users/route.ts"), "utf8");
    const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PATCH"));
    expect(post).toContain('temporary_password: suppliedPassword ? null : password');
    expect(post).toContain('response.headers.set("cache-control", "private, no-store")');
    expect(post).toContain("return response;");
  });
});


describe("IT user partial Auth failure contract", () => {
  it("records reconciliation required instead of reporting a successful edit", () => {
    const route = readFileSync(resolve(process.cwd(), "src/app/api/it-admin/v1/it-users/route.ts"), "utf8");
    const patch = route.slice(route.indexOf("export async function PATCH"), route.indexOf("export async function DELETE"));
    expect(patch).toContain('action: "it_system_user_auth_reconciliation_required"');
    expect(patch).toContain("auth_sync_confirmed: false");
    expect(patch).toContain('fail("it_user_auth_reconciliation_required"');
    expect(patch).toContain("password_change_requested: Boolean(password)");
    expect(patch.indexOf('fail("it_user_auth_reconciliation_required"')).toBeLessThan(patch.indexOf('action: password ?'));
  });
});
