import "server-only";
import bcrypt from "bcryptjs";

export type OwnerCredentialRequest =
  | { kind: "pin"; expectedOwnerId: string; secret: string }
  | { kind: "login_password"; expectedOwnerId: string; secret: string };

export class OwnerCredentialError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) {
    super(message);
    this.name = "OwnerCredentialError";
  }
}

export function parseOwnerCredential(body: unknown): OwnerCredentialRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new OwnerCredentialError("invalid_credential_body", "ข้อมูลเปลี่ยนรหัสไม่ถูกต้อง", 422);
  }
  const value = body as Record<string, unknown>;
  const allowed = new Set(["kind", "expected_owner_id", "secret", "confirm_secret"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) {
    throw new OwnerCredentialError("unexpected_credential_fields", "เปลี่ยนรหัสแยกจากการแก้ไขข้อมูลหรือสิทธิ์", 422);
  }
  const kind = value.kind;
  const expectedOwnerId = value.expected_owner_id;
  const secret = value.secret;
  if ((kind !== "pin" && kind !== "login_password") ||
      typeof expectedOwnerId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(expectedOwnerId) ||
      typeof secret !== "string" || secret !== value.confirm_secret) {
    throw new OwnerCredentialError("invalid_credential_confirmation", "ข้อมูลบัญชีหรือรหัสยืนยันไม่ตรงกัน", 422);
  }
  if (kind === "pin" && !/^\d{4,6}$/.test(secret)) {
    throw new OwnerCredentialError("owner_pin_invalid", "Owner PIN ต้องเป็นตัวเลข 4–6 หลัก", 422);
  }
  if (kind === "login_password" && (
    secret.length < 8 || Buffer.byteLength(secret, "utf8") > 72 || !secret.trim() || /[\u0000-\u001f\u007f]/.test(secret)
  )) {
    throw new OwnerCredentialError("owner_password_invalid", "รหัสผ่าน Login ต้องมีอย่างน้อย 8 ตัว และไม่เกิน 72 ไบต์ โดยไม่มีอักขระควบคุม", 422);
  }
  return { kind, expectedOwnerId, secret };
}

/** Hash and read back only server-side. Never return the secret/hash to the caller. */
export async function persistOwnerPin(
  ownerPin: string,
  write: (hash: string) => Promise<boolean>,
  read: () => Promise<string | null>
): Promise<void> {
  const hash = await bcrypt.hash(ownerPin, 12);
  if (!await write(hash)) {
    throw new OwnerCredentialError("owner_pin_write_unconfirmed", "ไม่สามารถยืนยันว่า PIN ถูกบันทึก กรุณาโหลดข้อมูลใหม่", 409);
  }
  const persisted = await read();
  if (!persisted || !await bcrypt.compare(ownerPin, persisted)) {
    throw new OwnerCredentialError("owner_pin_readback_failed", "ตรวจสอบ PIN หลังบันทึกไม่สำเร็จ กรุณาตรวจสถานะก่อนดำเนินการอีกครั้ง", 409);
  }
}

/** Supabase Auth confirms the password update; a read-back verifies the identity, not the secret. */
export async function persistOwnerLoginPassword(
  ownerId: string,
  secret: string,
  update: (password: string) => Promise<string | null>,
  read: () => Promise<string | null>
): Promise<void> {
  if (await update(secret) !== ownerId) {
    throw new OwnerCredentialError("owner_auth_password_write_unconfirmed", "Supabase Auth ไม่ยืนยันการเปลี่ยนรหัส Login กรุณาตรวจสถานะก่อนลองใหม่", 409);
  }
  if (await read() !== ownerId) {
    throw new OwnerCredentialError("owner_auth_password_readback_failed", "เปลี่ยนรหัส Login แล้วแต่ยังตรวจยืนยันบัญชี Auth ไม่สำเร็จ กรุณาตรวจสถานะก่อนลองใหม่", 409);
  }
}
