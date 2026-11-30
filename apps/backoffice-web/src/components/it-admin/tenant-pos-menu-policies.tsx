"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isPosMenuAlwaysEnabled, type PosMenuDefinition } from "@/lib/pos-menu-policy";
import type { MenuAvailability } from "@/lib/pos-menu-effective-state";
import styles from "./tenant-pos-menu-policies.module.css";
import { ACCOUNTANT_MORE_MENU_KEYS, ACCOUNTANT_SETTINGS_MENU_KEYS } from "@/lib/accountant-menu-policy";

type Data = { catalog: PosMenuDefinition[]; overrides: Record<string, boolean>; is_custom: boolean; is_optical_custom?: boolean;
  availability: Record<string, MenuAvailability>;
  sales_modes?: Record<string, boolean>;
  sales_modes_source?: "contract_override" | "package_default";
  disabled: number; unavailable: number; total: number; finance_package_allowed?: boolean; accountant_navigation?: { main: readonly string[]; more: readonly string[]; settings: readonly string[]; restricted: readonly string[] } };
type ResponseBody<T> = { data?: T | null; error?: { message?: string } | null };

export function TenantPosMenuPolicies({ tenantId, storeName }: {
  tenantId: string; storeName: string
}) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const endpoint = `/api/it-admin/v1/tenants/${encodeURIComponent(tenantId)}/pos-menu-policies`;

  const load = useCallback(async () => {
    try {
      const response = await fetch(endpoint, { cache: "no-store", credentials: "include" });
      const body = await response.json() as ResponseBody<Data>;
      if (!response.ok || !body.data) throw new Error(body.error?.message ?? "โหลดการตั้งค่าเมนูไม่สำเร็จ");
      setData(body.data); setError("");
    } catch (loadError) {
      setData(null); // Never present an outdated green switch after an API failure.
      setError(loadError instanceof Error ? loadError.message : "โหลดการตั้งค่าเมนูไม่สำเร็จ");
    } finally { setLoading(false); }
  }, [endpoint]);
  useEffect(() => { void load(); }, [load]);
  const main = useMemo(() => data?.catalog.filter(item => item.group === "main") ?? [], [data]);
  const byParent = useMemo(() => new Map(main.map(item => [item.key,
    data?.catalog.filter(child => child.parent === item.key && (data.is_custom || child.key !== "settings.branding")) ?? []
  ])), [data, main]);
  async function activateOpticalSales() {
    if (!data?.is_optical_custom || busy) return;
    if (!window.confirm(`เปิดสิทธิ์ POS Sales และเมนูหน้าขายสำหรับ CUSTOM Optical ร้าน ${storeName}?\n\nระบบจะใช้สิทธิ์ IT Admin ของท่าน และบันทึก Audit Log`)) return;
    setBusy("optical_sales_activation"); setError(""); setSuccess("");
    try {
      const response = await fetch(`/api/it-admin/v1/tenants/${encodeURIComponent(tenantId)}/optical-sales-activate`, {
        method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}"
      });
      const body = await response.json() as ResponseBody<{ activated: boolean }>;
      if (!response.ok || !body.data?.activated) throw new Error(body.error?.message ?? "เปิดสิทธิ์หน้าขายไม่สำเร็จ");
      await load();
      setSuccess("ตรวจสอบและเปิดสิทธิ์ POS Sales พร้อมเมนูหน้าขายเรียบร้อยแล้ว กรุณาทดสอบเข้าสู่ POS อีกครั้ง");
    } catch (activationError) {
      setError(activationError instanceof Error ? activationError.message : "เปิดสิทธิ์หน้าขายไม่สำเร็จ");
    } finally { setBusy(null); }
  }
  async function toggle(item: PosMenuDefinition) {
    if (!data || busy) return;
    if (isPosMenuAlwaysEnabled(item.key)) {
      setError("เมนูเปิด/ปิดกะเป็นเมนูหลักของ POS และเปิดใช้งานเสมอ");
      return;
    }
    const enabled = data.is_custom && item.key !== "main.finance" ? data.overrides[item.key] === true : data.overrides[item.key] !== false;
    const availability = data.availability?.[item.key];
    // The main switch shows actual POS availability, not an IT command that
    // cannot override package/branch access. Avoid a no-op toggle.
    if (!availability || (!data.is_custom && !availability.feature_allowed)) {
      setError("เมนูนี้ถูกปิดด้วยเงื่อนไขแพ็กเกจ/สาขา กรุณาตรวจสิทธิ์ฟีเจอร์ก่อน");
      return;
    }
    const prompt = enabled ? "ปิดใช้งาน" : "เปิดใช้งาน";
    const scopeNotice = item.key === "main.ai_assistant"
      ? "การปิด CpiPOS AI จะบล็อกทั้งเมนู หน้า AI และ API ของ AI สำหรับร้านนี้ทันที โดยไม่กระทบเมนู POS อื่น"
      : data.is_custom
        ? "CUSTOM: ปิดแล้วรายการจะถูกซ่อนจาก POS และ CRM โดยไม่แก้สิทธิ์แพ็กเกจ/พนักงาน"
        : "ล็อกเฉพาะเมนูที่เลือก โดยยังแสดงรายการและลิงก์ใน POS ไม่เปลี่ยนค่าของเมนูอื่นหรือสิทธิ์แพ็กเกจ";
    if (!window.confirm(`${prompt} "${item.label}" ของร้าน ${storeName}?\n\n${scopeNotice}`)) return;
    setBusy(item.key); setError(""); setSuccess("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ menu_key: item.key, is_enabled: !enabled })
      });
      const body = await response.json() as ResponseBody<{ is_enabled: boolean }>;
      if (!response.ok || !body.data) throw new Error(body.error?.message ?? "บันทึกไม่สำเร็จ");
      await load(); // Refresh both configured IT intent and real package availability.
      setSuccess(`${prompt}คำสั่ง IT สำหรับเมนู "${item.label}" แล้ว โปรดดูสถานะสิทธิ์ด้านล่าง`);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "บันทึกไม่สำเร็จ");
    } finally { setBusy(null); }
  }
  function menuRow(item: PosMenuDefinition, child: boolean) {
    const alwaysEnabled = isPosMenuAlwaysEnabled(item.key);
    const configured = alwaysEnabled || (data?.is_custom && item.key !== "main.finance" ? data.overrides[item.key] === true : data?.overrides[item.key] !== false);
    const entitlement = data?.availability?.[item.key];
    const allowed = entitlement?.feature_allowed === true;
    const effective = configured && allowed && entitlement?.reason === "available";
    const blockedByAccess = configured && !allowed;
    const featureLabel = entitlement?.feature_code;
    const message = item.key === "main.finance" && !allowed
      ? "เฉพาะ Business / CUSTOM ที่สัญญาใช้งานได้"
      : !configured
      ? (data?.is_custom ? "CUSTOM: ยังไม่ได้เปิดโดย IT" : "ปิดด้วยคำสั่ง IT")
      : data?.is_custom && entitlement?.reason === "it_locked"
        ? "CUSTOM: ต้องเปิดเมนูแม่จาก IT ก่อน"
      : entitlement?.reason === "contract_inactive"
        ? "ปิดจริงใน POS • สัญญาแพ็กเกจไม่พร้อมใช้งาน"
        : entitlement?.reason === "no_active_branch"
          ? "ปิดจริงใน POS • ไม่มีสาขาที่เปิดใช้งาน"
          : entitlement?.reason === "partial_branches"
            ? `ปิดในบางสาขา (${entitlement.available_branches}/${entitlement.total_branches} สาขาใช้งานได้)`
            : !allowed
              ? `ปิดจริงใน POS • ไม่มีสิทธิ์ฟีเจอร์ ${featureLabel ?? ""}`
              : "เปิดใช้งานใน POS";
    const enabledSalesModes = Object.entries(data?.sales_modes ?? {})
      .filter(([, enabled]) => enabled)
      .map(([key]) => key);
    const salesModeWarning = item.key === "main.sales" && configured && enabledSalesModes.length === 0;
    return <div key={item.key} className={child ? styles.child : styles.parent}>
      <div className={styles.menuLabel}>
        <strong>{item.label}{item.key === "main.ai_assistant" ? <span className={styles.aiBadge}>AI POLICY</span> : null}</strong>
        <small className={effective ? styles.available : styles.unavailable}>{message}</small>
        {blockedByAccess ? <small className={styles.accessHelp}>
          คำสั่ง IT: เปิด แต่เงื่อนไขแพ็กเกจ/สาขายังปิด •{" "}
          <a href={`/tenants/${encodeURIComponent(tenantId)}/features`}>ตรวจสิทธิ์ฟีเจอร์</a>
        </small> : null}
        {item.key === "main.sales" ? <small className={salesModeWarning ? styles.accessHelp : styles.available}>
          โหมดขายที่เปิดจริง: {enabledSalesModes.length ? enabledSalesModes.join(", ") : "ยังไม่มี"}
          {" • "}<a href={`/tenants/${encodeURIComponent(tenantId)}/features`}>ตั้งค่า Sales Modes</a>
        </small> : null}
      </div>
      <button type="button" role="switch" aria-checked={configured}
        aria-label={`${item.label}: คำสั่ง IT ${configured ? "เปิด" : "ปิด"}; ${effective ? "ใช้งาน POS ได้" : message}`}
        title={message}
        className={configured ? styles.switchOn : styles.switchOff}
        disabled={busy !== null || alwaysEnabled || !entitlement || (!data?.is_custom && !allowed)}
        onClick={() => void toggle(item)}>
        <span>{alwaysEnabled ? "เปิดเสมอ" : configured ? "เปิด IT" : "ปิด"}</span><i aria-hidden />
      </button>
    </div>;
  }
  return <div className={styles.root}>
    <header className={styles.header}><div>
      <strong>เปิด–ปิดเมนูหลักและเมนูย่อย POS (หน้าร้าน)</strong>
      <p>สวิตช์ชุดนี้ควบคุม POS โดยตรง ไม่ใช่เมนู CRM ของ Customer Portal</p>
      <p>สีเขียว = IT อนุญาตและแพ็กเกจรองรับทุกสาขา • สีเทา = IT สั่งปิด หรือแพ็กเกจ/สิทธิ์สาขาล็อก • สิทธิ์พนักงานรายคนตรวจแยก</p>
    </div><button type="button" className={styles.refresh} disabled={busy !== null}
      onClick={() => { setLoading(true); void load(); }}>รีเฟรช</button></header>
    {data?.is_optical_custom ? <div className={styles.note}>
      <strong>CUSTOM Optical: ซ่อมสิทธิ์เข้าหน้าขาย</strong>{" "}
      <button type="button" disabled={busy !== null || loading} onClick={() => void activateOpticalSales()}>
        เปิด POS Sales และเมนูหน้าขาย (เฉพาะร้านนี้)
      </button>
      <p>เปิดเฉพาะสิทธิ์ POS Sales พื้นฐานและเมนูหน้าขาย ไม่แก้ราคา สัญญา โควตา หรือสิทธิ์ลูกค้าร้านอื่น</p>
    </div> : null}
    {error ? <p role="alert" className={styles.error}>{error}</p> : null}
    {success ? <p role="status" className={styles.success}>{success}</p> : null}
    {loading ? <p className={styles.empty}>กำลังโหลดนโยบายเมนู…</p> : !data ? <p className={styles.empty}>ยังยืนยันสถานะเมนูไม่ได้ กรุณารีเฟรช</p> :
      main.map(item => <section className={styles.group} key={item.key}>
        {menuRow(item, false)}
        {item.key === "main.finance" ? <div className={styles.note}>
          <strong>ACCOUNTANT ROLE PROFILE · เฉพาะ Business / CUSTOM</strong>
          <p>ฝ่ายบัญชีเห็น การเงิน, เพิ่มเติม, ตั้งค่า และชำระแพ็กเกจ โดยไม่เห็นหน้าขาย / เปิดปิดกะ / จัดการผู้ใช้งาน</p>
          <p>เพิ่มเติม ({ACCOUNTANT_MORE_MENU_KEYS.length}): {ACCOUNTANT_MORE_MENU_KEYS.map(key => data?.catalog.find(menu => menu.key === key)?.label ?? key).join(" · ")}</p>
          <p>ตั้งค่า: ทุกเมนูย่อยยกเว้น ผู้ใช้งาน ({ACCOUNTANT_SETTINGS_MENU_KEYS.length} รายการ) และต้องใช้สิทธิ์ของร้าน/แพ็กเกจที่ถูกต้อง</p>
          <p>IT ปิดเมนูรายร้านได้ แต่สวิตช์ไม่สามารถเพิ่มสิทธิ์หน้าขายหรือข้ามการยืนยันตัวตนบัญชีได้</p>
        </div> : null}
        {(byParent.get(item.key)?.length ?? 0) > 0 ? <div className={styles.children}>
          {byParent.get(item.key)?.map(child => menuRow(child, true))}
        </div> : null}
      </section>)}
    {data?.is_custom ? <p className={styles.note}><a href={`/tenants/${encodeURIComponent(tenantId)}/currency`}>ตั้งค่าสกุลเงิน (CUSTOM) → ตรวจสอบบิลค้างและอนุมัติ THB / LAK โดย IT</a></p> : null}
    {data?.is_custom ? <p className={styles.note}>CUSTOM ใช้การซ่อนเมนูแบบอนุญาตเฉพาะรายการที่ IT เปิด (Explicit Allow) โดยเมนูแม่ต้องเปิดก่อนเมนูลูก และยังต้องตรวจสิทธิ์ฟีเจอร์/สาขาด้วย</p> : null}
    <p className={styles.note}>สวิตช์แสดงคำสั่ง IT (เปิด IT/ปิด) ส่วนข้อความด้านซ้ายแสดงสิทธิ์ที่ POS ใช้งานได้จริง หากแพ็กเกจยังไม่รองรับต้องเปิดสิทธิ์แยกต่างหาก • <a href={`/tenants/${encodeURIComponent(tenantId)}/features`}>ตรวจสิทธิ์ฟีเจอร์และ Sales Modes ของร้านนี้</a> • แพ็กเกจทั่วไปยังเป็น navigation lock ตามเดิม ส่วน CUSTOM ซ่อนเมนูที่ไม่ได้เปิดและตรวจสิทธิ์หน้าตามนโยบาย แต่ <strong>CpiPOS AI</strong> เป็น policy lock แบบบังคับ: เมื่อปิดจะบล็อกหน้า AI และ API ของ AI สำหรับร้านนั้นด้วย • POS อ่านสถานะใหม่เมื่อกลับเข้าแท็บ</p>
  </div>;
}
