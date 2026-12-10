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
