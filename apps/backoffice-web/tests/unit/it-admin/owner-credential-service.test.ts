import bcrypt from "bcryptjs";
import { describe, expect, it, vi } from "vitest";
import { parseOwnerCredential, persistOwnerLoginPassword, persistOwnerPin } from "@/lib/services/it-admin/owner-credential-service";
import { matchesPersistedFields } from "@/lib/services/it-admin/verified-mutation";

const ownerId = "8a000000-0000-4000-8000-000000000001";

describe("credential-only and persisted-row verification", () => {
  it("requires the same confirmation and exact kind, refuses mixed profile / role updates", () => {
    expect(parseOwnerCredential({ kind: "pin", expected_owner_id: ownerId, secret: "8642", confirm_secret: "8642" }).kind).toBe("pin");
    expect(() => parseOwnerCredential({ kind: "pin", expected_owner_id: ownerId, secret: "8642", confirm_secret: "1234" })).toThrow();
    expect(() => parseOwnerCredential({ kind: "pin", expected_owner_id: ownerId, secret: "8642", confirm_secret: "8642", role: "owner" })).toThrow();
    expect(() => parseOwnerCredential({ kind: "login_password", expected_owner_id: ownerId, secret: "1234", confirm_secret: "1234" })).toThrow();
  });

  it("never silently trims or truncates a Login password", () => {
    const password = " test-password ";
    expect(parseOwnerCredential({ kind: "login_password", expected_owner_id: ownerId, secret: password, confirm_secret: password }).secret).toBe(password);
    const tooLong = "ก".repeat(25);
    expect(() => parseOwnerCredential({ kind: "login_password", expected_owner_id: ownerId, secret: tooLong, confirm_secret: tooLong })).toThrow();
  });

  it("verifies the stored PIN hash and never returns the PIN or hash", async () => {
    let persisted: string | null = null;
    const result = await persistOwnerPin("8642", async hash => { persisted = hash; return true; }, async () => persisted);
    expect(result).toBeUndefined();
    expect(persisted).not.toBe("8642");
    expect(await bcrypt.compare("8642", persisted!)).toBe(true);
  });

  it("rejects a zero-row PIN write, and a stale hash after a nominal write", async () => {
    const read = vi.fn(async () => null);
    await expect(persistOwnerPin("8642", async () => false, read)).rejects.toMatchObject({ code: "owner_pin_write_unconfirmed" });
    expect(read).not.toHaveBeenCalled();
    const stale = await bcrypt.hash("1111", 4);
    await expect(persistOwnerPin("8642", async () => true, async () => stale)).rejects.toMatchObject({ code: "owner_pin_readback_failed" });
  });

  it("requires confirmation from Auth and the same read-back identity", async () => {
    const update = vi.fn(async () => ownerId);
    const read = vi.fn(async () => ownerId);
    await expect(persistOwnerLoginPassword(ownerId, "fictional-test-pass", update, read)).resolves.toBeUndefined();
    expect(update).toHaveBeenCalledWith("fictional-test-pass");
    expect(read).toHaveBeenCalledTimes(1);
    await expect(persistOwnerLoginPassword(ownerId, "fictional-test-pass", async () => null, read)).rejects.toMatchObject({ code: "owner_auth_password_write_unconfirmed" });
    await expect(persistOwnerLoginPassword(ownerId, "fictional-test-pass", update, async () => "wrong-user")).rejects.toMatchObject({ code: "owner_auth_password_readback_failed" });
  });

  it("rejects empty rows, wrong tenants, wrong boolean values and stale fields", () => {
    const expected = { id: "fictional", tenant_id: "a", is_enabled: false };
    expect(matchesPersistedFields({ ...expected, updated_at: "now" }, expected)).toBe(true);
    expect(matchesPersistedFields(null, expected)).toBe(false);
    expect(matchesPersistedFields([], expected)).toBe(false);
    expect(matchesPersistedFields({ ...expected, tenant_id: "b" }, expected)).toBe(false);
    expect(matchesPersistedFields({ ...expected, is_enabled: true }, expected)).toBe(false);
  });
});
