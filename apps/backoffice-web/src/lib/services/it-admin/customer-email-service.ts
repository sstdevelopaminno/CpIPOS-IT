import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getTenantNotificationLanguage } from "@/lib/server/tenant-notification-language";
import { localizeCustomerSystemEmail } from "./localized-customer-email";

export type CustomerEmailEventType = "store_activation" | "payment_confirmation" | "subscription_due_reminder" | "trial_expiry_reminder" | "tenant_deletion_warning" | "sales_retention_export" | "daily_sales_summary" | "daily_sales_summary_test";
export type CustomerEmailTriggerMode = "automatic" | "manual";
export type CustomerEmailDeliveryStatus =
  | "sent"
  | "already_sent"
  | "automatic_disabled"
  | "suppressed"
  | "blocked"
  | "failed";

type CommunicationSettings = {
  billing_email: string;
  support_email: string;
  billing_sender_name: string;
  support_sender_name: string;
  auto_send_store_activation: boolean;
  auto_send_payment_confirmation: boolean;
  auto_send_subscription_due_reminder: boolean;
  auto_send_trial_expiry_reminder: boolean;
  auto_send_sales_retention_export: boolean;
  auto_send_daily_sales_summary: boolean;
  company_thai_name: string;
  company_english_name: string;
  contact_phone: string;
  website_url: string;
  email_footer_note: string;
};

type DeliveryRow = {
  id: string;
  event_key: string;
  status: "pending" | "sending" | "sent" | "blocked" | "failed";
  attempt_count: number;
  last_attempt_at: string | null;
  sent_at: string | null;
};

export type CustomerEmailDeliveryResult = {
  status: CustomerEmailDeliveryStatus;
  delivery_id?: string;
  message?: string;
};

export type CustomerEmailMessage = {
  subject: string;
  textBody: string;
  htmlBody: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RETRY_COOLDOWN_MS = 5 * 60 * 1000;
const STALE_SENDING_MS = 10 * 60 * 1000;
// Conservative reserve for consumer Gmail/MailApp (100 recipients per rolling day).
// This ledger is shared by IT notification types; the Apps Script bridge enforces its own live reserve.
const AUTO_EMAIL_24H_CAP = 50;
const BILLING_REMINDER_COOLDOWN_HOURS = 72;
const TYPO_DOMAINS = new Map([
  ["amil.com", "gmail.com"],
  ["gmai.com", "gmail.com"],
  ["gmial.com", "gmail.com"],
  ["gmal.com", "gmail.com"],
  ["gmail.co", "gmail.com"],
  ["hotmai.com", "hotmail.com"],
  ["outlok.com", "outlook.com"]
]);

const DEFAULT_SETTINGS: CommunicationSettings = {
  billing_email: "cuttingpointtech@gmail.com",
  support_email: "cuttingpointtech.support@gmail.com",
  billing_sender_name: "CUTTING POINT INNOVATION",
  support_sender_name: "Cutting Point Innovation Support",
  auto_send_store_activation: true,
  auto_send_payment_confirmation: true,
  auto_send_subscription_due_reminder: true,
  auto_send_trial_expiry_reminder: true,
  auto_send_sales_retention_export: true,
  auto_send_daily_sales_summary: true,
  company_thai_name: "บริษัท คัตติ้ง พอยท์ อินโนเวชั่น จำกัด",
  company_english_name: "CUTTING POINT INNOVATION CO., LTD.",
  contact_phone: "098-5460-355",
  website_url: "https://cuttingpointinnovation.vercel.app/",
  email_footer_note: "หากต้องการความช่วยเหลือ กรุณาติดต่อ Support"
};

function text(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

/** Translate provider authorization failures into a safe, actionable IT diagnostic. */
export function customerEmailFailureMessage(value: unknown) {
  const raw = text(value instanceof Error ? value.message : value, 500);
  if (/mail_bridge_wrong_sender|wrong_mailbox_configuration|support_mailbox_config_mismatch/i.test(raw)) {
    return "Mail Bridge ยังไม่ได้สลับเป็น cuttingpointtech@gmail.com กรุณาตรวจบัญชี Google ที่ Deploy Apps Script, Script Properties และค่า Vercel ก่อนส่งซ้ำ";
  }
  if (/support_mailbox_authorization_required/i.test(raw)) {
    return "Google Apps Script ต้องยืนยันบัญชี Support อีกครั้ง: เปิด Apps Script เดิม แล้วรัน authorizeSupportMailBridge ให้สำเร็จก่อน Deploy Web App เวอร์ชันล่าสุด โดยไม่ต้องสร้างร้านซ้ำ";
  }
  if (/Session\.getEffectiveUser|userinfo\.email|authorization is required/i.test(raw)) {
    return "Google Apps Script ของอีเมลบริษัท cuttingpointtech@gmail.com ยังไม่ได้รับสิทธิ์ OAuth (userinfo.email) กรุณารัน authorizeSupportMailBridge ภายใต้บัญชีบริษัทและ Deploy เวอร์ชันใหม่";
  }
  return raw || "mail_delivery_failed";
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function thaiDate(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeZone: "Asia/Bangkok"
  }).format(parsed);
}

function money(amount: number, currency = "THB") {
  return new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: currency || "THB"
  }).format(amount);
}

function companySignatureText(settings: CommunicationSettings) {
  return [
    "",
    settings.email_footer_note,
    "",
    settings.company_thai_name,
    settings.company_english_name,
    "",
    `อีเมล: ${settings.support_email}`,
    `โทรศัพท์: ${settings.contact_phone}`,
    `เว็บไซต์: ${settings.website_url}`
  ].join("\n");
}

function companySignatureHtml(settings: CommunicationSettings) {
  const supportEmail = escapeHtml(settings.support_email);
  const website = escapeHtml(settings.website_url);
  const phone = escapeHtml(settings.contact_phone);
  const phoneHref = settings.contact_phone.replace(/[^0-9+]/g, "");
  return [
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:24px;border-top:1px solid #dbe5f3">',
    '<tr><td style="padding:22px 4px 2px;font-family:Arial,\'Noto Sans Thai\',sans-serif;color:#0f2747">',
    `<div style="font-size:15px;font-weight:800;line-height:1.5">${escapeHtml(settings.company_thai_name)}</div>`,
    `<div style="margin-top:2px;font-size:13px;color:#66758b">${escapeHtml(settings.company_english_name)}</div>`,
    '<div style="height:12px"></div>',
    `<div style="font-size:12px;line-height:1.8;color:#52657f">อีเมล: <a href="mailto:${supportEmail}" style="color:#1467e8;text-decoration:none">${supportEmail}</a></div>`,
    `<div style="font-size:12px;line-height:1.8;color:#52657f">โทรศัพท์: <a href="tel:${escapeHtml(phoneHref)}" style="color:#1467e8;text-decoration:none">${phone}</a></div>`,
    `<div style="font-size:12px;line-height:1.8;color:#52657f">เว็บไซต์: <a href="${website}" style="color:#1467e8;text-decoration:none">${website}</a></div>`,
    '</td></tr></table>'
  ].join("");
}

function brandMessage(
  message: CustomerEmailMessage,
  settings: CommunicationSettings,
  eventType: CustomerEmailEventType
): CustomerEmailMessage {
  const isOverdue = eventType === "subscription_due_reminder" &&
    message.subject.startsWith("แจ้งยอดค้างชำระ");
  const statusIcon = eventType === "payment_confirmation" || eventType === "store_activation"
    ? "✓" : isOverdue ? "!" : "i";
  const statusColor = isOverdue ? "#b45309" :
    statusIcon === "✓" ? "#176fe8" : "#345c91";
  const statusBackground = isOverdue ? "#fff8e8" :
    statusIcon === "✓" ? "#eaf3ff" : "#f1f5fb";
  const title = eventType === "payment_confirmation"
    ? "ยืนยันการรับชำระเงินเรียบร้อย"
    : eventType === "subscription_due_reminder"
      ? isOverdue ? "แจ้งยอดค้างชำระแพ็กเกจ CpIPOS" : "แจ้งเตือนรอบชำระแพ็กเกจ CpIPOS"
      : eventType === "trial_expiry_reminder"
        ? "ช่วงทดลองใช้ CpIPOS ใกล้สิ้นสุด"
        : eventType === "tenant_deletion_warning"
          ? "แจ้งเตือนการรักษาข้อมูลก่อนลบร้าน"
        : eventType === "sales_retention_export"
      ? "ไฟล์ประวัติการขายพร้อมดาวน์โหลด"
      : eventType === "daily_sales_summary_test"
        ? "ทดสอบ · สรุปยอดขายประจำวัน"
        : eventType === "daily_sales_summary"
          ? "สรุปยอดขายประจำวัน"
          : "เปิดใช้งานระบบสำเร็จแล้ว";
  const subtitle = eventType === "payment_confirmation"
    ? "บริษัทได้รับและตรวจสอบการชำระเงินเรียบร้อยแล้ว ระบบได้เปิด/ต่ออายุแพ็กเกจ CpIPOS ให้แล้ว"
    : eventType === "subscription_due_reminder"
      ? isOverdue
        ? "รอบบริการนี้เลยกำหนดชำระแล้ว กรุณาตรวจสอบยอดคงค้างและแจ้งชำระผ่านช่องทางของ CpIPOS"
        : "แจ้งข้อมูลรอบชำระแพ็กเกจและระยะผ่อนผัน เพื่อให้ร้านวางแผนต่ออายุได้"
      : eventType === "trial_expiry_reminder"
        ? "แจ้งเตือนก่อนสิ้นสุดสิทธิ์ทดลองใช้ เพื่อให้เจ้าของร้านเลือกแพ็กเกจและชำระก่อนสิทธิ์หมด"
        : eventType === "tenant_deletion_warning"
          ? "ระบบกำลังรักษาข้อมูลร้านตามนโยบายหลังสิ้นสุดบริการ ก่อนส่งให้ IT ตรวจสอบการลบถาวร"
        : eventType === "sales_retention_export"
      ? "ระบบได้จัดเก็บประวัติการขายที่พ้นระยะเก็บข้อมูลออนไลน์เป็นไฟล์ส่วนตัวเรียบร้อยแล้ว"
      : eventType === "daily_sales_summary_test"
        ? "อีเมลทดสอบสำหรับ IT เท่านั้น ข้อมูลและหน้าตาเหมือนอีเมลสรุปยอดขายจริง แต่ไม่ส่งถึงลูกค้า"
        : eventType === "daily_sales_summary"
          ? "ภาพรวมยอดขายของร้านจากระบบ CpIPOS สำหรับวันก่อนหน้า สรุปให้อ่านง่ายทั้งคอมพิวเตอร์ แท็บเล็ต และมือถือ"
          : "ร้านค้าของคุณพร้อมเริ่มใช้งานระบบ CpIPOS แล้ว";
  const website = escapeHtml(settings.website_url);
  const footerNote = escapeHtml(settings.email_footer_note);

  const htmlBody = [
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media screen and (max-width:600px){.cp-shell-pad{padding:14px 8px!important}.cp-content-pad{padding:24px 16px 22px!important}.cp-summary-cell{display:block!important;width:100%!important;box-sizing:border-box!important;padding:0 0 10px!important}.cp-summary-gap{display:none!important}.cp-products th,.cp-products td{padding:9px 6px!important;font-size:11px!important}.cp-brand-title{font-size:23px!important}}</style></head><body style="margin:0;padding:0;background:#f3f6fb;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background:#f3f6fb">',
    '<tr><td align="center" class="cp-shell-pad" style="padding:28px 12px">',
    '<table role="presentation" width="640" cellspacing="0" cellpadding="0" style="width:100%;max-width:640px;border-collapse:separate;border-spacing:0;background:#ffffff;border:1px solid #dbe5f3;border-radius:18px;overflow:hidden;box-shadow:0 12px 32px rgba(25,54,93,.08)">',
    '<tr><td style="padding:24px 30px;background:#165bc4;background:linear-gradient(135deg,#123f86,#2382ef);font-family:Arial,\'Noto Sans Thai\',sans-serif;color:#ffffff">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>',
    '<td style="font-size:27px;font-weight:900;letter-spacing:-.5px">CpIPOS</td>',
    '<td align="right" style="font-size:11px;line-height:1.5;color:#dbeafe">ระบบจัดการร้านค้า<br>เพื่อการเติบโตของธุรกิจคุณ</td>',
    '</tr></table></td></tr>',
    '<tr><td class="cp-content-pad" style="padding:34px 34px 28px;font-family:Arial,\'Noto Sans Thai\',sans-serif;color:#142946">',
    '<div style="text-align:center">',
    `<div style="width:64px;height:64px;line-height:64px;margin:0 auto 16px;border-radius:50%;background:${statusBackground};color:${statusColor};font-size:36px;font-weight:900">${statusIcon}</div>`,
    `<div class="cp-brand-title" style="font-size:27px;font-weight:900;line-height:1.3;color:#102a50">${escapeHtml(title)}</div>`,
    `<div style="max-width:500px;margin:10px auto 0;font-size:14px;line-height:1.7;color:#66758b">${escapeHtml(subtitle)}</div>`,
    '</div>',
    `<div style="margin-top:24px">${message.htmlBody}</div>`,
    '<div style="text-align:center;margin:26px 0 8px">',
    `<a href="${website}" style="display:inline-block;min-width:230px;padding:14px 24px;border-radius:10px;background:#176fe8;color:#ffffff;font-size:15px;font-weight:800;text-decoration:none">เว็บไซต์ CpIPOS &nbsp;›</a>`,
    '</div>',
    `<div style="margin-top:24px;padding:14px 16px;border-radius:12px;background:#f5f9ff;color:#536780;font-size:12px;line-height:1.65;text-align:center">${footerNote}</div>`,
    companySignatureHtml(settings),
    '</td></tr></table>',
    '<div style="padding:14px 8px 0;font-family:Arial,\'Noto Sans Thai\',sans-serif;font-size:10px;color:#94a3b8">อีเมลธุรกรรมจากระบบ CpIPOS</div>',
    '</td></tr></table></body></html>'
  ].join("");

  return {
    subject: message.subject,
    textBody: message.textBody + companySignatureText(settings),
    htmlBody
  };
}

export function customerEmailProblem(value: string) {
  const normalized = value.trim().toLowerCase();
  if (!EMAIL.test(normalized)) return "รูปแบบอีเมลผู้รับไม่ถูกต้อง";
  const domain = normalized.split("@")[1] ?? "";
  const suggestion = TYPO_DOMAINS.get(domain);
  return suggestion ? `โดเมนอีเมล ${domain} อาจพิมพ์ผิด (อาจหมายถึง ${suggestion}) กรุณาแก้ข้อมูลลูกค้าก่อนส่ง` : "";
}

async function loadSettings(db: SupabaseClient): Promise<CommunicationSettings> {
  const result = await db.from("it_communication_settings")
    .select("billing_email,support_email,billing_sender_name,support_sender_name,auto_send_store_activation,auto_send_payment_confirmation,auto_send_subscription_due_reminder,auto_send_trial_expiry_reminder,auto_send_sales_retention_export,auto_send_daily_sales_summary,company_thai_name,company_english_name,contact_phone,website_url,email_footer_note")
    .eq("id", "default").maybeSingle<CommunicationSettings>();
  if (result.error) throw new Error("communication_settings_read_failed");
  return result.data ?? DEFAULT_SETTINGS;
}

async function updateDelivery(db: SupabaseClient, id: string, patch: Record<string, unknown>) {
  const result = await db.from("customer_email_deliveries")
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (result.error) throw new Error("customer_email_delivery_update_failed");
}

async function getOrCreateDelivery(input: {
  db: SupabaseClient;
  eventType: CustomerEmailEventType;
  sourceId: string;
  tenantId: string | null;
  to: string;
  subject: string;
  triggerMode: CustomerEmailTriggerMode;
  actorUserId?: string | null;
  eventKeySuffix?: string | null;
}) {
  const suffix = text(input.eventKeySuffix, 80).replace(/[^a-zA-Z0-9_-]/g, "");
  const eventKey = `${input.eventType}:${input.sourceId}${suffix ? `:${suffix}` : ""}`;
  const existing = await input.db.from("customer_email_deliveries")
    .select("id,event_key,status,attempt_count,last_attempt_at,sent_at")
    .eq("event_key", eventKey).maybeSingle<DeliveryRow>();
  if (existing.error) throw new Error("customer_email_delivery_read_failed");
  if (existing.data) return existing.data;

  const inserted = await input.db.from("customer_email_deliveries").insert({
    event_type: input.eventType,
    event_key: eventKey,
    tenant_id: input.tenantId,
    source_id: input.sourceId,
    recipient_email: input.to,
    subject: input.subject,
    trigger_mode: input.triggerMode,
    created_by: input.actorUserId ?? null
  }).select("id,event_key,status,attempt_count,last_attempt_at,sent_at").maybeSingle<DeliveryRow>();

  if (!inserted.error && inserted.data) return inserted.data;
  if (inserted.error?.code !== "23505") throw new Error("customer_email_delivery_create_failed");

  const raced = await input.db.from("customer_email_deliveries")
    .select("id,event_key,status,attempt_count,last_attempt_at,sent_at")
    .eq("event_key", eventKey).maybeSingle<DeliveryRow>();
  if (raced.error || !raced.data) throw new Error("customer_email_delivery_race_read_failed");
  return raced.data;
}

export function buildStoreActivationEmail(input: {
  storeName: string;
  storeCode: string;
  ownerName: string;
  ownerCode?: string | null;
  trialExpiresAt?: string | null;
  supportEmail: string;
}): CustomerEmailMessage {
  const subject = `เปิดระบบ POS | ${text(input.storeName, 120)} | CpIPOS`;
  const rawStoreCode = text(input.storeCode, 20);
  const storeCode = /^\d{6}$/.test(rawStoreCode) ? rawStoreCode : "—";
  const lines = [
    `เรียน ${text(input.ownerName, 120) || text(input.storeName, 120)}`,
    "",
    "ระบบ CpIPOS ของร้านได้รับการเปิดใช้งานแล้ว",
    `ร้านค้า: ${text(input.storeName, 180)}`,
    `Store Code: ${storeCode}`,
    input.ownerCode ? `รหัสผู้ใช้งาน Owner: ${text(input.ownerCode, 20)}` : "",
    `สิ้นสุดช่วงทดลองใช้: ${thaiDate(input.trialExpiresAt)}`,
    "",
    "เพื่อความปลอดภัย ระบบจะไม่ส่ง PIN หรือรหัสลับทางอีเมล",
    `หากต้องการความช่วยเหลือ ติดต่อ Support: ${text(input.supportEmail, 254)}`
  ].filter(Boolean);

  const rows = [
    ["ร้านค้า", input.storeName],
    ["Store Code", storeCode],
    input.ownerCode ? ["รหัสผู้ใช้งาน Owner", input.ownerCode] : null,
    ["สิ้นสุดช่วงทดลองใช้", thaiDate(input.trialExpiresAt)]
  ].filter(Boolean) as string[][];

  const html = [
    `<p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#52657f">เรียน <strong style="color:#142946">${escapeHtml(input.ownerName || input.storeName)}</strong></p>`,
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0;border:1px solid #cfe0f5;border-radius:12px;background:#f8fbff;overflow:hidden">',
    ...rows.map((row, index) => `<tr><td style="padding:13px 16px;border-bottom:${index === rows.length - 1 ? "0" : "1px solid #e3ebf5"};font-size:12px;color:#64748b;width:42%">${escapeHtml(row[0])}</td><td style="padding:13px 16px;border-bottom:${index === rows.length - 1 ? "0" : "1px solid #e3ebf5"};font-size:14px;font-weight:800;color:#102a50">${escapeHtml(row[1])}</td></tr>`),
    '</table>',
    '<div style="margin-top:18px;padding:13px 15px;border-radius:10px;background:#fff8e8;color:#7a5512;font-size:12px;line-height:1.65"><strong>เพื่อความปลอดภัย:</strong> ระบบจะไม่ส่ง PIN หรือรหัสลับทางอีเมล</div>'
  ].join("");

  return { subject, textBody: lines.join("\n"), htmlBody: html };
}

export function buildPaymentConfirmationEmail(input: {
  storeName: string;
  ownerName?: string | null;
  packageName: string;
  receiptNumber: string;
  amount: number;
  currency?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  billingEmail: string;
  supportEmail: string;
}): CustomerEmailMessage {
  const subject = `ยืนยันการรับชำระเงินและเปิดใช้งาน CpIPOS | ${text(input.storeName, 100)} | แพ็กเกจ ${text(input.packageName, 100)}`;
  const lines = [
    `เรียน ${text(input.ownerName, 120) || text(input.storeName, 120)}`,
    "",
    "บริษัทได้รับและตรวจสอบการชำระเงินเรียบร้อยแล้ว ระบบได้เปิด/ต่ออายุแพ็กเกจ CpIPOS ให้แล้ว",
    `ร้านค้า: ${text(input.storeName, 180)}`,
    `แพ็กเกจ: ${text(input.packageName, 120)}`,
    `เลขที่ใบเสร็จ: ${text(input.receiptNumber, 80)}`,
    `ยอดรับชำระ: ${money(input.amount, input.currency || "THB")}`,
    `รอบบริการ: ${thaiDate(input.periodStart)} - ${thaiDate(input.periodEnd)}`,
    "",
    "ใบเสร็จฉบับจริงสามารถเปิดดูได้จากเมนูแพ็กเกจและการชำระเงินใน CpIPOS",
    `ติดต่อฝ่ายบัญชี: ${text(input.billingEmail, 254)}`,
    `ติดต่อ Support: ${text(input.supportEmail, 254)}`
  ];

  const rows = [
    ["ร้านค้า", input.storeName],
    ["แพ็กเกจ", input.packageName],
    ["เลขที่ใบเสร็จ", input.receiptNumber],
    ["ยอดรับชำระ", money(input.amount, input.currency || "THB")],
    ["รอบบริการ", `${thaiDate(input.periodStart)} - ${thaiDate(input.periodEnd)}`]
  ];

  const html = [
    `<p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#52657f">เรียน <strong style="color:#142946">${escapeHtml(input.ownerName || input.storeName)}</strong></p>`,
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0;border:1px solid #cfe0f5;border-radius:12px;background:#f8fbff;overflow:hidden">',
    ...rows.map((row, index) => `<tr><td style="padding:13px 16px;border-bottom:${index === rows.length - 1 ? "0" : "1px solid #e3ebf5"};font-size:12px;color:#64748b;width:42%">${escapeHtml(row[0])}</td><td style="padding:13px 16px;border-bottom:${index === rows.length - 1 ? "0" : "1px solid #e3ebf5"};font-size:14px;font-weight:800;color:${row[0] === "ยอดรับชำระ" ? "#176fe8" : "#102a50"}">${escapeHtml(row[1])}</td></tr>`),
    '</table>',
    '<p style="margin:18px 0 0;font-size:12px;line-height:1.65;color:#66758b">ใบเสร็จฉบับจริงสามารถเปิดดูได้จากเมนูแพ็กเกจและการชำระเงินใน CpIPOS</p>'
  ].join("");

  return { subject, textBody: lines.join("\n"), htmlBody: html };
}



export function buildSubscriptionDueReminderEmail(input: {
  storeName:string; ownerName?:string|null; packageName:string; dueAt:string;
  daysRemaining:number; amountDue:number; currency?:string|null; billingInterval:string;
}): CustomerEmailMessage {
  const due=thaiDate(input.dueAt);
  const interval=input.billingInterval==="yearly"?"รายปี":"รายเดือน";
  const overdue=input.daysRemaining<0;
  const subject=`${overdue ? "แจ้งยอดค้างชำระแพ็กเกจ CpIPOS" : "แจ้งเตือนต่อแพ็กเกจ CpIPOS"} | ${text(input.storeName,100)} | ครบกำหนด ${due}`;
  const owner=text(input.ownerName,120)||text(input.storeName,120);
  const timing=overdue?`ค้างชำระ ${Math.abs(input.daysRemaining)} วัน · อยู่ในช่วงผ่อนผันตามสิทธิ์แพ็กเกจ`:`เหลือ ${Math.max(0,input.daysRemaining)} วัน`;
  const chargeLabel=overdue?"ยอดค้างชำระสำหรับรอบบิลนี้":"ค่าบริการรอบถัดไป";
  const note=overdue
    ? "กรุณาตรวจสอบยอดค้างของรอบบิลนี้และแจ้งชำระผ่าน CpIPOS หรือ Customer Portal หากส่งหลักฐานแล้ว กรุณารอผลตรวจสอบจาก IT โดยยังไม่ถือว่าเป็นการรับชำระสำเร็จ"
    : "กรุณาตรวจสอบรอบบิลและแจ้งชำระผ่าน CpIPOS หรือ Customer Portal ภายในกำหนด";
  const lines=[
    `เรียน ${owner}`,"",
    overdue?`แจ้งยอดค่าบริการแพ็กเกจ ${text(input.packageName,120)} ของร้าน`:`แพ็กเกจ ${text(input.packageName,120)} ของร้านใกล้สิ้นสุดรอบบริการ`,
    `ครบกำหนด: ${due}`,
    `สถานะกำหนดชำระ: ${timing}`,
    `${chargeLabel}: ${money(input.amountDue,input.currency||"THB")} (${interval})`,"",
    note,
    "อีเมลฉบับนี้เป็นการแจ้งเตือน ไม่ใช่ใบเสร็จหรือหลักฐานรับชำระเงิน"
  ];
  const html=[
    `<p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#52657f">เรียน <strong style="color:#142946">${escapeHtml(owner)}</strong></p>`,
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0;border:1px solid #cfe0f5;border-radius:12px;background:#f8fbff;overflow:hidden">',
    `<tr><td style="padding:13px 16px;font-size:12px;color:#64748b">ร้านค้า</td><td style="padding:13px 16px;font-size:14px;font-weight:800;color:#102a50">${escapeHtml(input.storeName)}</td></tr>`,
    `<tr><td style="padding:13px 16px;border-top:1px solid #e3ebf5;font-size:12px;color:#64748b">แพ็กเกจ</td><td style="padding:13px 16px;border-top:1px solid #e3ebf5;font-size:14px;font-weight:800;color:#102a50">${escapeHtml(input.packageName)} · ${escapeHtml(interval)}</td></tr>`,
    `<tr><td style="padding:13px 16px;border-top:1px solid #e3ebf5;font-size:12px;color:#64748b">ครบกำหนด</td><td style="padding:13px 16px;border-top:1px solid #e3ebf5;font-size:14px;font-weight:900;color:#b45309">${escapeHtml(due)} · ${escapeHtml(timing)}</td></tr>`,
    `<tr><td style="padding:13px 16px;border-top:1px solid #e3ebf5;font-size:12px;color:#64748b">${escapeHtml(chargeLabel)}</td><td style="padding:13px 16px;border-top:1px solid #e3ebf5;font-size:14px;font-weight:900;color:#176fe8">${escapeHtml(money(input.amountDue,input.currency||"THB"))}</td></tr>`,
    '</table>',
    `<div style="margin-top:18px;padding:13px 15px;border-radius:10px;background:#fff8e8;color:#7a5512;font-size:12px;line-height:1.65">${escapeHtml(note)} · อีเมลนี้ไม่ใช่หลักฐานรับชำระเงิน</div>`
  ].join("");
  return {subject,textBody:lines.join("\n"),htmlBody:html};
}

export function buildTrialExpiryReminderEmail(input: {
  storeName:string; ownerName?:string|null; packageName:string; dueAt:string;
  daysRemaining:number; amountDue:number; currency?:string|null;
}): CustomerEmailMessage {
  const due=thaiDate(input.dueAt);
  const owner=text(input.ownerName,120)||text(input.storeName,120);
  const subject=`ทดลองใช้ CpIPOS ใกล้สิ้นสุด | ${text(input.storeName,100)} | ${due}`;
  const lines=[
    `เรียน ${owner}`,"",
    `ช่วงทดลองใช้ของร้านจะสิ้นสุดวันที่ ${due}`,
    `คงเหลือ: ${Math.max(0,input.daysRemaining)} วัน`,
    `แพ็กเกจที่ตั้งไว้: ${text(input.packageName,120)}`,
    `ค่าบริการเริ่มต้นรอบแรก: ${money(input.amountDue,input.currency||"THB")}`,"",
    "หากต้องการใช้งานต่อ กรุณาเปิดเมนูแพ็กเกจ/ชำระเงินและดำเนินการก่อนสิทธิ์ทดลองหมด",
    "หากชำระล่วงหน้าและ IT ยืนยันแล้ว ระบบจะไม่ส่งอีเมลเตือนชำระซ้ำ"
  ];
  const html=[
    `<p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#52657f">เรียน <strong style="color:#142946">${escapeHtml(owner)}</strong></p>`,
    `<div style="padding:18px;border:1px solid #f3d9a6;border-radius:12px;background:#fff9ee;text-align:center"><div style="font-size:12px;color:#7a5512">สิ้นสุดช่วงทดลองใช้</div><div style="margin-top:5px;font-size:22px;font-weight:900;color:#9a5b08">${escapeHtml(due)}</div><div style="margin-top:5px;font-size:12px;color:#7a5512">เหลือ ${Math.max(0,input.daysRemaining)} วัน</div></div>`,
    `<div style="margin-top:14px;padding:14px 16px;border:1px solid #dbe5f3;border-radius:12px;background:#f8fbff;font-size:13px;line-height:1.8;color:#52657f">แพ็กเกจ <strong style="color:#102a50">${escapeHtml(input.packageName)}</strong><br>ค่าบริการรอบแรก <strong style="color:#176fe8">${escapeHtml(money(input.amountDue,input.currency||"THB"))}</strong></div>`,
    '<p style="margin:18px 0 0;font-size:12px;line-height:1.65;color:#66758b">หากต้องการใช้งานต่อ กรุณาดำเนินการจากเมนูแพ็กเกจ/ชำระเงินก่อนสิทธิ์ทดลองหมด ระบบจะไม่เตือนชำระซ้ำหากมีการยืนยันชำระล่วงหน้าแล้ว</p>'
  ].join("");
  return {subject,textBody:lines.join("\n"),htmlBody:html};
}

export function buildTenantDeletionWarningEmail(input: {
  storeName: string;
  ownerName?: string | null;
  lifecycleKind: "trial" | "subscription";
  deletionReviewAt: string;
  daysRemaining: number;
  finalNotice: boolean;
  suspensionNotice?: boolean;
}): CustomerEmailMessage {
  const owner = text(input.ownerName, 120) || text(input.storeName, 120);
  const reviewDate = thaiDate(input.deletionReviewAt);
  const lifecycleLabel = input.lifecycleKind === "trial" ? "ช่วงทดลองใช้" : "แพ็กเกจที่ชำระเงินจริง";
  const subject = input.suspensionNotice
    ? `แจ้งสถานะการระงับบริการ CpIPOS | ${text(input.storeName, 100)}`
    : input.finalNotice
    ? `แจ้งเตือนครั้งสุดท้ายก่อนตรวจลบร้าน | ${text(input.storeName, 100)} | CpIPOS`
    : `แจ้งเตือนการรักษาข้อมูลร้าน | ${text(input.storeName, 100)} | CpIPOS`;
  const timing = input.suspensionNotice
    ? `ระบบระงับการขายหลังครบช่วงผ่อนผัน 2 เดือน ข้อมูลร้านยังเก็บต่อถึง ${reviewDate} เพื่อให้ติดต่อ IT และแจ้งชำระได้`
    : input.finalNotice
    ? "ครบกำหนดรักษาข้อมูลแล้ว วันนี้ระบบจะส่งรายการให้ IT ตรวจสอบก่อนลบถาวร"
    : `เหลือ ${Math.max(0, input.daysRemaining)} วันก่อนครบกำหนดรักษาข้อมูล`;
  const lines = [
    `เรียน ${owner}`,
    "",
    input.suspensionNotice?`ร้าน ${text(input.storeName, 180)} ครบช่วงผ่อนผันและถูกระงับการใช้งานขายชั่วคราว`:`ร้าน ${text(input.storeName, 180)} สิ้นสุด${lifecycleLabel}แล้ว และระบบกำลังรักษาข้อมูลตามนโยบาย CpIPOS`,
    timing,
    `วันที่ส่งให้ IT ตรวจสอบการลบ: ${reviewDate}`,
    "",
    "หากต้องการใช้งานต่อ กรุณาต่อแพ็กเกจหรือติดต่อ Support ก่อน IT ยืนยันการลบ",
    "เมื่อ IT ยืนยันลบ ระบบจะตัดการเชื่อมต่อร้าน ลบข้อมูลที่เกี่ยวข้อง และปลดการจัดการอุปกรณ์ที่รองรับก่อนลบถาวร"
  ];
  const html = [
    `<p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#52657f">เรียน <strong style="color:#142946">${escapeHtml(owner)}</strong></p>`,
    `<div style="padding:18px;border:1px solid #fecaca;border-radius:12px;background:#fff7f7;text-align:center"><div style="font-size:12px;color:#991b1b">${input.suspensionNotice ? "ระงับการใช้งาน" : input.finalNotice ? "แจ้งเตือนครั้งสุดท้าย" : "ช่วงรักษาข้อมูล"}</div><div style="margin-top:6px;font-size:21px;font-weight:900;color:#7f1d1d">${escapeHtml(reviewDate)}</div><div style="margin-top:6px;font-size:12px;color:#991b1b">${escapeHtml(timing)}</div></div>`,
    `<div style="margin-top:14px;padding:14px 16px;border:1px solid #dbe5f3;border-radius:12px;background:#f8fbff;font-size:13px;line-height:1.8;color:#52657f">สถานะ: <strong style="color:#102a50">${escapeHtml(lifecycleLabel)}</strong><br>หากต้องการใช้งานต่อ กรุณาต่อแพ็กเกจหรือติดต่อ Support ก่อน IT ยืนยันการลบ</div>`,
    '<p style="margin:18px 0 0;font-size:12px;line-height:1.65;color:#66758b">ระบบจะไม่ลบร้านอัตโนมัติ การลบถาวรต้องผ่านการยืนยันของ IT และหากเป็นอุปกรณ์ที่อยู่ภายใต้ MDM ระบบจะปลด Device Owner ก่อนเพื่อให้ลูกค้าถอนติดตั้งแอปได้ตามปกติ</p>'
  ].join("");
  return { subject, textBody: lines.join("\n"), htmlBody: html };
}


function thaiBusinessDate(value: string) {
  const parsed = new Date(value + "T12:00:00+07:00");
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "long",
    timeZone: "Asia/Bangkok"
  }).format(parsed);
}

export function buildDailySalesSummaryEmail(input: {
  storeName: string;
  ownerName?: string | null;
  businessDate: string;
  currency?: string | null;
  grossTotal: number;
  completedCount: number;
  netTotal: number;
  cancelledCount: number;
  cashTotal: number;
  bankTransferTotal: number;
  topProducts: Array<{ rank: number; name: string; quantity: number; sales_amount: number }>;
}): CustomerEmailMessage {
  const owner = text(input.ownerName, 120) || text(input.storeName, 120);
  const dateLabel = thaiBusinessDate(input.businessDate);
  const subject = `สรุปยอดขายประจำวันที่ ${dateLabel} | ${text(input.storeName, 100)} | CpIPOS`;
  const topProducts = (input.topProducts ?? []).slice(0, 3);

  const amountLabel = (amount: number) => input.currency === null ? "—"
    : input.currency === undefined ? money(amount, "THB")
    : new Intl.NumberFormat("th-TH", { style: "currency", currency: input.currency, currencyDisplay: "code" }).format(amount);
  const currencyNotice = "ไม่แสดงยอดเงินเมื่อยืนยันสกุลเงินเดียวกันไม่ได้";

  const lines = [
    `เรียน ${owner}`,
    "",
    `สรุปยอดขายร้าน ${text(input.storeName, 180)} ประจำวันที่ ${dateLabel}`,
    `ยอดก่อนส่วนลด: ${amountLabel(input.grossTotal)}`,
    `จำนวนบิลขายสำเร็จ: ${input.completedCount.toLocaleString("th-TH")} บิล`,
    `ยอดขายสุทธิ: ${amountLabel(input.netTotal)}`,
    `บิลยกเลิก: ${input.cancelledCount.toLocaleString("th-TH")} บิล`,
    `ชำระเงินสด: ${amountLabel(input.cashTotal)}`,
    `ชำระเงินโอน: ${amountLabel(input.bankTransferTotal)}`,
    "",
    ...(input.currency === null ? [currencyNotice + ": —", ""] : []),
    "สินค้าขายดี 3 อันดับ",
    ...topProducts.map((product) =>
      `อันดับ ${product.rank}: ${text(product.name, 160)} · ${Number(product.quantity || 0).toLocaleString("th-TH")} ชิ้น · ${amountLabel(Number(product.sales_amount || 0))}`
    ),
    "",
    "ข้อมูลนี้สรุปตามวันปฏิทินประเทศไทย (Asia/Bangkok) ตั้งแต่ 00:00 ถึงก่อน 00:00 ของวันถัดไป"
  ];

  const metric = (label: string, value: string, tone = "#102a50") => [
    '<td class="cp-summary-cell" width="50%" valign="top" style="width:50%;padding:0 5px 10px">',
    `<div style="min-height:86px;padding:15px;border:1px solid #dbe5f3;border-radius:12px;background:#f8fbff">`,
    `<div style="font-size:11px;font-weight:700;color:#718198">${escapeHtml(label)}</div>`,
    `<div style="margin-top:7px;font-size:20px;font-weight:900;line-height:1.25;color:${tone}">${escapeHtml(value)}</div>`,
    '</div></td>'
  ].join("");

  const productRows = topProducts.length
    ? topProducts.map((product, index) => [
        '<tr>',
        `<td style="padding:11px 8px;border-top:${index ? "1px solid #edf2f7" : "0"};font-size:12px;font-weight:900;color:#176fe8;width:48px">#${product.rank}</td>`,
        `<td style="padding:11px 8px;border-top:${index ? "1px solid #edf2f7" : "0"};font-size:12px;font-weight:800;color:#102a50">${escapeHtml(product.name)}</td>`,
        `<td align="right" style="padding:11px 8px;border-top:${index ? "1px solid #edf2f7" : "0"};font-size:12px;color:#52657f;white-space:nowrap">${Number(product.quantity || 0).toLocaleString("th-TH")} ชิ้น</td>`,
        `<td align="right" style="padding:11px 8px;border-top:${index ? "1px solid #edf2f7" : "0"};font-size:12px;font-weight:800;color:#102a50;white-space:nowrap">${escapeHtml(amountLabel(Number(product.sales_amount || 0)))}</td>`,
        '</tr>'
      ].join("")).join("")
    : '<tr><td colspan="4" style="padding:16px;text-align:center;font-size:12px;color:#94a3b8">ไม่มีข้อมูลสินค้า</td></tr>';

  const html = [
    `<p style="margin:0 0 16px;font-size:14px;line-height:1.7;color:#52657f">เรียน <strong style="color:#142946">${escapeHtml(owner)}</strong></p>`,
    `<div style="margin-bottom:18px;padding:13px 15px;border-radius:12px;background:#edf5ff;color:#164f9c;font-size:13px;font-weight:800;text-align:center">สรุปยอดขายประจำวันที่ ${escapeHtml(dateLabel)} · รวมทุกสาขา</div>`,
    ...(input.currency === null ? [`<p>${escapeHtml(currencyNotice)}</p>`] : []),
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>',
    metric("ยอดก่อนส่วนลด", amountLabel(input.grossTotal), "#176fe8"),
    metric("จำนวนบิลขายสำเร็จ", `${input.completedCount.toLocaleString("th-TH")} บิล`),
    '</tr><tr>',
    metric("ยอดขายสุทธิ", amountLabel(input.netTotal), "#15803d"),
    metric("บิลยกเลิก", `${input.cancelledCount.toLocaleString("th-TH")} บิล`, input.cancelledCount > 0 ? "#b45309" : "#102a50"),
    '</tr><tr>',
    metric("ชำระเงินสด", amountLabel(input.cashTotal)),
    metric("ชำระเงินโอน", amountLabel(input.bankTransferTotal)),
    '</tr></table>',
    '<div style="margin-top:12px;border:1px solid #dbe5f3;border-radius:12px;overflow:hidden;background:#ffffff">',
    '<div style="padding:14px 16px;background:#f8fbff;border-bottom:1px solid #e5edf7;font-size:13px;font-weight:900;color:#102a50">สินค้าขายดี 3 อันดับ</div>',
    '<table class="cp-products" role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">',
    productRows,
    '</table></div>',
    '<div style="margin-top:16px;padding:12px 14px;border-radius:10px;background:#f8fafc;color:#64748b;font-size:11px;line-height:1.7">ระบบสรุปตามวันปฏิทินประเทศไทย (Asia/Bangkok) ตั้งแต่ 00:00 ถึงก่อน 00:00 ของวันถัดไป และจะส่งเฉพาะวันที่มีบิลขายสำเร็จอย่างน้อย 1 บิล</div>'
  ].join("");

  return { subject, textBody: lines.join("\n"), htmlBody: html };
}

export function buildSalesRetentionExportEmail(input: {
  storeName: string;
  ownerName?: string | null;
  packageName?: string | null;
  retentionMonths: number;
  rangeStartAt?: string | null;
  rangeEndAt?: string | null;
  orderCount: number;
  itemCount: number;
  paymentCount: number;
  shiftCount: number;
  stockMovementCount: number;
  grossTotal: number;
  paidTotal: number;
  ordersUrl: string;
  itemsUrl: string;
  paymentsUrl: string;
  shiftsUrl: string;
  stockMovementsUrl: string;
  expiresAtLabel: string;
}): CustomerEmailMessage {
  const subject = `ไฟล์ประวัติการขาย CpIPOS | ${text(input.storeName, 100)} | ${input.retentionMonths} เดือน`;
  const owner = text(input.ownerName, 120) || text(input.storeName, 120);
  const range = `${thaiDate(input.rangeStartAt)} - ${thaiDate(input.rangeEndAt)}`;
  const lines = [
    `เรียน ${owner}`,
    "",
    `ระบบได้จัดเก็บประวัติการขายที่เก่ากว่า ${input.retentionMonths} เดือนเป็นไฟล์ส่วนตัวเรียบร้อยแล้ว`,
    `ร้านค้า: ${text(input.storeName, 180)}`,
    input.packageName ? `แพ็กเกจ: ${text(input.packageName, 120)}` : "",
    `ช่วงข้อมูล: ${range}`,
    `จำนวนบิล: ${input.orderCount.toLocaleString("th-TH")} บิล`,
    `จำนวนกะที่หมดระยะเก็บ: ${input.shiftCount.toLocaleString("th-TH")} กะ`,
    `ประวัติ Stock Movement: ${input.stockMovementCount.toLocaleString("th-TH")} รายการ`,
    `ยอดขายรวม: ${money(input.grossTotal, "THB")}`,
    `ยอดรับชำระรวม: ${money(input.paidTotal, "THB")}`,
    "",
    `ไฟล์สรุปบิล: ${input.ordersUrl}`,
    `ไฟล์รายการสินค้าในบิล: ${input.itemsUrl}`,
    `ไฟล์การชำระเงิน: ${input.paymentsUrl}`,
    `ไฟล์ประวัติกะ: ${input.shiftsUrl}`,
    `ไฟล์ประวัติ Stock Movement: ${input.stockMovementsUrl}`,
    "",
    `ลิงก์ดาวน์โหลดมีอายุถึง ${input.expiresAtLabel}`,
    "สินค้า หมวดสินค้า และยอดคงเหลือปัจจุบันไม่ได้ถูกลบจากระบบ",
    "ระบบจะลบเฉพาะข้อมูลธุรกรรมที่พ้นระยะเก็บของแพ็กเกจ หลังสร้างไฟล์และส่งอีเมลสำเร็จแล้วเท่านั้น"
  ].filter(Boolean);

  const html = [
    `<p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#52657f">เรียน <strong style="color:#142946">${escapeHtml(owner)}</strong></p>`,
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0;border:1px solid #cfe0f5;border-radius:12px;background:#f8fbff;overflow:hidden">',
    `<tr><td style="padding:13px 16px;border-bottom:1px solid #e3ebf5;font-size:12px;color:#64748b;width:42%">ร้านค้า</td><td style="padding:13px 16px;border-bottom:1px solid #e3ebf5;font-size:14px;font-weight:800;color:#102a50">${escapeHtml(input.storeName)}</td></tr>`,
    `<tr><td style="padding:13px 16px;border-bottom:1px solid #e3ebf5;font-size:12px;color:#64748b">ช่วงข้อมูล</td><td style="padding:13px 16px;border-bottom:1px solid #e3ebf5;font-size:14px;font-weight:800;color:#102a50">${escapeHtml(range)}</td></tr>`,
    `<tr><td style="padding:13px 16px;border-bottom:1px solid #e3ebf5;font-size:12px;color:#64748b">จำนวนบิล</td><td style="padding:13px 16px;border-bottom:1px solid #e3ebf5;font-size:14px;font-weight:800;color:#102a50">${input.orderCount.toLocaleString("th-TH")} บิล</td></tr>`,
    `<tr><td style="padding:13px 16px;border-bottom:1px solid #e3ebf5;font-size:12px;color:#64748b">ยอดขายรวม</td><td style="padding:13px 16px;border-bottom:1px solid #e3ebf5;font-size:14px;font-weight:800;color:#176fe8">${escapeHtml(money(input.grossTotal, "THB"))}</td></tr>`,
    `<tr><td style="padding:13px 16px;font-size:12px;color:#64748b">ยอดรับชำระรวม</td><td style="padding:13px 16px;font-size:14px;font-weight:800;color:#176fe8">${escapeHtml(money(input.paidTotal, "THB"))}</td></tr>`,
    '</table>',
    '<div style="margin-top:20px;padding:16px;border:1px solid #dbeafe;border-radius:12px;background:#ffffff">',
    '<div style="font-size:13px;font-weight:900;color:#102a50;margin-bottom:12px">ดาวน์โหลดไฟล์ประวัติการขาย</div>',
    `<div style="margin:8px 0"><a href="${escapeHtml(input.ordersUrl)}" style="color:#176fe8;font-size:13px;font-weight:800;text-decoration:none">1. รายการบิล (orders.csv)</a></div>`,
    `<div style="margin:8px 0"><a href="${escapeHtml(input.itemsUrl)}" style="color:#176fe8;font-size:13px;font-weight:800;text-decoration:none">2. รายการสินค้าในบิล (items.csv)</a></div>`,
    `<div style="margin:8px 0"><a href="${escapeHtml(input.paymentsUrl)}" style="color:#176fe8;font-size:13px;font-weight:800;text-decoration:none">3. รายการชำระเงิน (payments.csv)</a></div>`,
    `<div style="margin:8px 0"><a href="${escapeHtml(input.shiftsUrl)}" style="color:#176fe8;font-size:13px;font-weight:800;text-decoration:none">4. ประวัติกะ (shifts.csv)</a></div>`,
    `<div style="margin:8px 0"><a href="${escapeHtml(input.stockMovementsUrl)}" style="color:#176fe8;font-size:13px;font-weight:800;text-decoration:none">5. ประวัติ Stock Movement (stock_movements.csv)</a></div>`,
    `<div style="margin-top:12px;font-size:11px;line-height:1.6;color:#64748b">ลิงก์มีอายุถึง ${escapeHtml(input.expiresAtLabel)} หากหมดอายุสามารถติดต่อ Support เพื่อออกลิงก์ใหม่ได้</div>`,
    '</div>',
    '<div style="margin-top:18px;padding:13px 15px;border-radius:10px;background:#ecfdf5;color:#166534;font-size:12px;line-height:1.65"><strong>ข้อมูลที่ไม่ถูกลบ:</strong> สินค้า หมวดสินค้า และยอดคงเหลือปัจจุบันยังอยู่ในระบบตามปกติ ระบบลบเฉพาะประวัติธุรกรรมที่พ้นระยะเก็บของแพ็กเกจหลังส่งอีเมลสำเร็จ</div>'
  ].join("");

  return { subject, textBody: lines.join("\n"), htmlBody: html };
}


export async function prepareCustomerEmailPreview(input: {
  db: SupabaseClient;
  eventType: CustomerEmailEventType;
  message: CustomerEmailMessage;
}): Promise<{
  message: CustomerEmailMessage;
  companyTestEmail: string;
}> {
  const settings = await loadSettings(input.db);
  return {
    message: brandMessage(input.message, settings, input.eventType),
    companyTestEmail: settings.billing_email.trim().toLowerCase()
  };
}

/** Suppress non-urgent automatic mail if the shared Gmail account is becoming busy.
 * This is a conservative ledger-based guard; Apps Script must check live quota too.
 */
async function automaticEmailBudgetProblem(db: SupabaseClient, to: string, eventType: CustomerEmailEventType): Promise<string|null> {
  const windowStart = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [sent, inflight] = await Promise.all([
    db.from("customer_email_deliveries").select("id", { count: "exact", head: true })
      .eq("status", "sent").gte("sent_at", windowStart),
    db.from("customer_email_deliveries").select("id", { count: "exact", head: true })
      .eq("status", "sending").gte("last_attempt_at", windowStart)
  ]);
  // If delivery accounting cannot be read, fail closed rather than risk bulk mail.
  if (sent.error || inflight.error) return "email_budget_unavailable";
  if ((sent.count ?? 0) + (inflight.count ?? 0) >= AUTO_EMAIL_24H_CAP) return "email_daily_budget_reserved";
  if (eventType === "subscription_due_reminder" || eventType === "tenant_deletion_warning") {
    const reminderStart = new Date(Date.now() - BILLING_REMINDER_COOLDOWN_HOURS * 60 * 60 * 1000).toISOString();
    const reminders = await db.from("customer_email_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("recipient_email", to)
      .in("event_type", ["subscription_due_reminder", "tenant_deletion_warning"])
      .eq("status", "sent")
      .gte("sent_at", reminderStart);
    if (reminders.error) return "email_recipient_cooldown_unavailable";
    if ((reminders.count ?? 0) > 0) return "email_recipient_cooldown_72h";
  }
  return null;
}

export async function deliverCustomerEmail(input: {
  db: SupabaseClient;
  eventType: CustomerEmailEventType;
  sourceId: string;
  tenantId: string | null;
  to: string;
  message: CustomerEmailMessage;
  triggerMode: CustomerEmailTriggerMode;
  actorUserId?: string | null;
  eventKeySuffix?: string | null;
}): Promise<CustomerEmailDeliveryResult> {
  const settings = await loadSettings(input.db);
  const notificationLanguage = await getTenantNotificationLanguage(input.db, input.tenantId);
  const brandedMessage = notificationLanguage === "th"
    ? brandMessage(input.message, settings, input.eventType)
    : localizeCustomerSystemEmail(input.message, input.eventType, notificationLanguage,
        {email:settings.support_email,website:settings.website_url,company:settings.company_english_name});
  const automaticEnabled = input.eventType === "store_activation"
    ? settings.auto_send_store_activation
    : input.eventType === "payment_confirmation"
      ? settings.auto_send_payment_confirmation
      : input.eventType === "subscription_due_reminder"
        ? settings.auto_send_subscription_due_reminder
        : input.eventType === "trial_expiry_reminder"
          ? settings.auto_send_trial_expiry_reminder
          : input.eventType === "tenant_deletion_warning"
            ? settings.auto_send_subscription_due_reminder
          : input.eventType === "daily_sales_summary" || input.eventType === "daily_sales_summary_test"
        ? settings.auto_send_daily_sales_summary
        : settings.auto_send_sales_retention_export;
  if (input.triggerMode === "automatic" && !automaticEnabled) {
    return { status: "automatic_disabled", message: "ปิดการส่งอัตโนมัติไว้ในการตั้งค่า" };
  }

  const to = input.to.trim().toLowerCase();
  const problem = customerEmailProblem(to);
  const delivery = await getOrCreateDelivery({
    db: input.db,
    eventType: input.eventType,
    sourceId: input.sourceId,
    tenantId: input.tenantId,
    to,
    subject: brandedMessage.subject,
    triggerMode: input.triggerMode,
    actorUserId: input.actorUserId,
    eventKeySuffix: input.eventKeySuffix
  });

  if (delivery.status === "sent") {
    return { status: "already_sent", delivery_id: delivery.id, message: "อีเมลเหตุการณ์นี้ถูกส่งสำเร็จแล้ว ระบบป้องกันการส่งซ้ำ" };
  }

  const lastAttempt = delivery.last_attempt_at ? Date.parse(delivery.last_attempt_at) : 0;
  const now = Date.now();
  if (delivery.status === "sending" && lastAttempt && now - lastAttempt < STALE_SENDING_MS) {
    return { status: "suppressed", delivery_id: delivery.id, message: "อีเมลกำลังถูกส่งจากคำสั่งก่อนหน้า" };
  }
  if (delivery.status === "failed" && lastAttempt && now - lastAttempt < RETRY_COOLDOWN_MS) {
    return { status: "suppressed", delivery_id: delivery.id, message: "ป้องกันการส่งซ้ำ กรุณารออย่างน้อย 5 นาทีก่อนลองใหม่" };
  }

  if (input.triggerMode === "automatic") {
    const budgetProblem = await automaticEmailBudgetProblem(input.db, to, input.eventType);
    if (budgetProblem) return { status: "suppressed", delivery_id: delivery.id, message: budgetProblem };
  }

  if (problem) {
    await updateDelivery(input.db, delivery.id, {
      status: "blocked",
      last_error: problem,
      last_attempt_at: new Date().toISOString()
    });
    return { status: "blocked", delivery_id: delivery.id, message: problem };
  }

  const bridgeUrl = process.env.CPIPOS_MAIL_BRIDGE_URL?.trim();
  const bridgeSecret = process.env.CPIPOS_MAIL_BRIDGE_SECRET?.trim();
  if (!bridgeUrl || !bridgeSecret) {
    const message = "ยังไม่ได้ตั้งค่า CPIPOS_MAIL_BRIDGE_URL / CPIPOS_MAIL_BRIDGE_SECRET จึงยังส่งอีเมลจริงไม่ได้";
    await updateDelivery(input.db, delivery.id, {
      status: "blocked",
      last_error: message,
      last_attempt_at: new Date().toISOString()
    });
    return { status: "blocked", delivery_id: delivery.id, message };
  }

  const verifiedBridgeUrl = bridgeUrl;
  const verifiedBridgeSecret = bridgeSecret;
  // Verify the authenticated sending identity before consuming a customer
  // email. Deploying new IT code must never send through the old Support Gmail.
  // This is intentionally a no-send request to the same bridge URL and secret.
  async function verifySenderMailbox() {
    const statusResponse = await fetch(verifiedBridgeUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "status", secret: verifiedBridgeSecret }),
      signal: AbortSignal.timeout(8000)
    });
    const statusPayload = await statusResponse.json().catch(() => null) as
      { ok?: boolean; mailbox?: string; error?: string } | null;
    if (!statusResponse.ok || statusPayload?.ok !== true) {
      throw new Error(text(statusPayload?.error || `mail_bridge_status_http_${statusResponse.status}`, 300));
    }
    if (statusPayload.mailbox?.trim().toLowerCase() !== "cuttingpointtech@gmail.com") {
      throw new Error("mail_bridge_wrong_sender");
    }
  }

  let claimStatus = delivery.status;
  if (delivery.status === "sending" && lastAttempt && now - lastAttempt >= STALE_SENDING_MS) {
    await updateDelivery(input.db, delivery.id, {
      status: "failed",
      last_error: "stale_sending_recovered"
    });
    claimStatus = "failed";
  }

  const claimed = await input.db.from("customer_email_deliveries").update({
    status: "sending",
    trigger_mode: input.triggerMode,
    recipient_email: to,
    subject: brandedMessage.subject,
    attempt_count: delivery.attempt_count + 1,
    last_attempt_at: new Date().toISOString(),
    last_error: null,
    updated_at: new Date().toISOString()
  }).eq("id", delivery.id).eq("status", claimStatus)
    .select("id").maybeSingle<{ id: string }>();

  if (claimed.error) throw new Error("customer_email_delivery_claim_failed");
  if (!claimed.data) {
    return { status: "suppressed", delivery_id: delivery.id, message: "คำสั่งส่งซ้ำถูกระงับ" };
  }

  try {
    await verifySenderMailbox();
    const response = await fetch(bridgeUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secret: bridgeSecret,
        idempotencyKey: delivery.event_key,
        to,
        subject: brandedMessage.subject,
        textBody: brandedMessage.textBody,
        htmlBody: brandedMessage.htmlBody,
        senderName: ["payment_confirmation","subscription_due_reminder","trial_expiry_reminder","tenant_deletion_warning"].includes(input.eventType)
          ? settings.billing_sender_name : settings.support_sender_name,
        replyTo: ["payment_confirmation","subscription_due_reminder","trial_expiry_reminder","tenant_deletion_warning"].includes(input.eventType)
          ? settings.billing_email : settings.support_email
      }),
      signal: AbortSignal.timeout(8000)
    });

    const payload = await response.json().catch(() => null) as { ok?: boolean; messageId?: string; mailbox?: string; error?: string } | null;
    if (!response.ok || payload?.ok !== true) {
      throw new Error(text(payload?.error || `mail_bridge_http_${response.status}`, 300));
    }
    if (payload.mailbox?.trim().toLowerCase() !== "cuttingpointtech@gmail.com") {
      throw new Error("mail_bridge_wrong_sender");
    }

    await updateDelivery(input.db, delivery.id, {
      status: "sent",
      sent_at: new Date().toISOString(),
      last_error: null,
      provider: "google_apps_script_gmailapp",
      provider_message_id: text(payload?.messageId, 300) || null
    });
    return { status: "sent", delivery_id: delivery.id, message: "Gmail รับคำสั่งส่งอีเมลแล้ว กรุณาตรวจสอบข้อความใน Gmail Sent" };
  } catch (error) {
    const message = customerEmailFailureMessage(error);
    await updateDelivery(input.db, delivery.id, { status: "failed", last_error: message });
    return { status: "failed", delivery_id: delivery.id, message };
  }
}