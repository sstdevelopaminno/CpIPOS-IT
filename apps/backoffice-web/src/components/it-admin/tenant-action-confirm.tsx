"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./tenant-action-confirm.module.css";

type Tone = "info" | "warning" | "danger";
type PendingConfirmation = {
  action: string;
  storeName: string;
  resolve: (value: boolean) => void;
};

type Copy = {
  eyebrow: string;
  title: string;
  description: string;
  confirmLabel: string;
  tone: Tone;
};

const actionCopy: Record<string, Copy> = {
  update_profile: {
    eyebrow: "STORE PROFILE",
    title: "ยืนยันการบันทึกข้อมูลร้าน",
    description: "ชื่อร้าน เบอร์ติดต่อ ที่อยู่ หรือโลโก้ร้านจะถูกอัปเดตและบันทึก Audit Log",
    confirmLabel: "ยืนยันบันทึกข้อมูลร้าน",
    tone: "info"
  },
  create_branch: {
    eyebrow: "BRANCH CREATE",
    title: "ยืนยันการเปิดสาขาใหม่",
    description: "ระบบจะสร้างสาขาใหม่ให้ร้านนี้ และบันทึกผู้ดำเนินการไว้ใน Audit Log",
    confirmLabel: "ยืนยันเปิดสาขา",
    tone: "info"
  },
  create_cashier: {
    eyebrow: "CASHIER REGISTRATION",
    title: "ยืนยันเพิ่มเครื่องแคชเชียร์",
    description: "เครื่องใหม่จะเข้าสู่ทะเบียน CpIPOS ออนไลน์ และใช้โควตาเครื่อง Active ตามสัญญาแพ็กเกจ",
    confirmLabel: "เพิ่มเครื่อง", tone: "info"
  },
  update_cashier: {
    eyebrow: "CASHIER SETTINGS",
    title: "ยืนยันแก้ไขเครื่องแคชเชียร์",
    description: "ชื่อเครื่อง เคาน์เตอร์ และตำแหน่งจะปรากฏบน CpIPOS ออนไลน์หลังบันทึก",
    confirmLabel: "บันทึกเครื่อง", tone: "info"
  },
  enable_cashier: {
    eyebrow: "CASHIER ACCESS",
    title: "เปิดเครื่องแคชเชียร์?",
    description: "ระบบจะตรวจโควตาแพ็กเกจและสิทธิ์สาขาก่อนเปิดเครื่อง",
    confirmLabel: "เปิดเครื่อง", tone: "info"
  },
  disable_cashier: {
    eyebrow: "CASHIER ACCESS",
    title: "ปิดเครื่องแคชเชียร์?",
    description: "เครื่องจะถูกปิดการเข้า POS และยกเลิกเซสชันที่ใช้งานอยู่ ไม่ใช่คำสั่งปิดเครื่องทางกายภาพ",
    confirmLabel: "ปิดเครื่อง", tone: "warning"
  },
  delete_cashier: {
    eyebrow: "CASHIER REMOVAL",
    title: "ยืนยันลบเครื่องแคชเชียร์?",
    description: "เครื่องจะถูกนำออกจากหน้าล็อกอิน POS แต่คงประวัติบิล กะ และ Audit Log ระบบปฏิเสธหากยังมีกะเปิดอยู่",
    confirmLabel: "ลบเครื่อง", tone: "danger"
  },
  update_branch: {
    eyebrow: "BRANCH UPDATE",
    title: "ยืนยันการบันทึกข้อมูลสาขา",
    description: "ชื่อสาขา ที่อยู่ หรือสถานะสาขาจะถูกอัปเดตทันทีหลังยืนยัน",
    confirmLabel: "ยืนยันบันทึกสาขา",
    tone: "info"
  },
  update_owner_profile: {
    eyebrow: "OWNER LOGIN",
    title: "ยืนยันการบันทึก Owner / POS Login",
    description: "ข้อมูลเจ้าของร้าน อีเมล Login และรหัสพนักงาน POS จะถูกอัปเดตพร้อม Audit Log",
    confirmLabel: "ยืนยันบันทึก Owner",
    tone: "info"
  },
  update_owner_login_password: {
    eyebrow: "OWNER EMAIL LOGIN",
    title: "ยืนยันการเปลี่ยนรหัส Login ด้วยอีเมล",
    description: "รหัสเดิมจะใช้เข้าสู่ระบบครั้งถัดไปไม่ได้ การเปลี่ยนนี้ไม่แก้ไข PIN หรือสิทธิ์ POS และอาจมีผลต่อเซสชัน Auth ของบัญชีนี้",
    confirmLabel: "ยืนยันเปลี่ยนรหัส Login",
    tone: "warning"
  },
  update_owner_pin: {
    eyebrow: "OWNER PIN",
    title: "ยืนยันการบันทึกรหัสเจ้าของร้าน",
    description: "PIN ใหม่จะถูกเข้ารหัสและใช้ยืนยันสิทธิ์ Owner/Manager หลังจากบันทึก",
    confirmLabel: "ยืนยันบันทึกรหัส",
    tone: "warning"
  },
  update_contract: {
    eyebrow: "CONTRACT UPDATE",
    title: "ยืนยันการแก้ไขสัญญา",
    description: "วันที่เริ่ม รอบสัญญา หรือวันหมดอายุจะเปลี่ยนทันที และระบบจะบันทึก Audit Log",
    confirmLabel: "ยืนยันการแก้ไข",
    tone: "info"
  },
  grant_promo_extension: {
    eyebrow: "PROMOTION / FREE EXTENSION",
    title: "ยืนยันการให้สิทธิ์พิเศษ?",
    description: "ระบบจะต่อวันใช้งานให้ร้านนี้โดยไม่สร้าง Settlement หรือใบเสร็จใหม่ และบันทึกผู้ดำเนินการ เหตุผล และวันหมดอายุใหม่ใน Audit",
    confirmLabel: "ยืนยันให้สิทธิ์พิเศษ",
    tone: "info"
  },
  approve_custom_terms_draft: {
    eyebrow: "CUSTOM QUOTE APPROVAL",
    title: "อนุมัติข้อเสนอ CUSTOM โดยไม่เปลี่ยนสัญญา?",
    description: "บันทึกผู้อนุมัติร่าง CUSTOM เพื่อเตรียมเสนอราคาเท่านั้น ยังไม่เปลี่ยนโควตาสัญญา แพ็กเกจ โหมดขาย หรือสร้างรายการชำระเงินจริง",
    confirmLabel: "อนุมัติข้อเสนอ",
    tone: "warning"
  },
  prepare_paid_package: {
    eyebrow: "PACKAGE BILLING",
    title: "สร้างรายการชำระแพ็กเกจ?",
    description: "ขั้นตอนนี้ยังไม่เปิดแพ็กเกจและยังไม่ออกใบเสร็จ ระบบจะส่งรายการไปตารางชำระแพ็กเกจเพื่อให้ IT ตรวจเงินเข้าจริงก่อน",
    confirmLabel: "สร้างรายการชำระ",
    tone: "info"
  },
  change_package: {
    eyebrow: "PACKAGE CHANGE",
    title: "ไม่อนุญาตให้เปิดแพ็กเกจแบบชำระเงินจริงโดยตรง",
    description: "แพ็กเกจที่มีค่าบริการต้องผ่านรายการชำระและ Settlement เพื่อให้มีรอบบิลและใบเสร็จทุกครั้ง",
    confirmLabel: "รับทราบ",
    tone: "warning"
  },
  suspend_package: {
    eyebrow: "PACKAGE SUSPEND",
    title: "หยุดแพ็กเกจชั่วคราว?",
    description: "ลูกค้าจะถูกระงับสิทธิ์ตาม Feature Gate และข้อความที่กำหนดจะถูกใช้แจ้งบน POS",
    confirmLabel: "หยุดแพ็กเกจ",
    tone: "warning"
  },
  resume_package: {
    eyebrow: "PACKAGE RESUME",
    title: "เปิดแพ็กเกจกลับมาใช้งาน?",
    description: "ระบบจะคืนสถานะสัญญาก่อนถูกระงับและปลดการล็อกสิทธิ์ของร้าน",
    confirmLabel: "เปิดใช้งานต่อ",
    tone: "info"
  },
  cancel_subscription: {
    eyebrow: "CANCEL SUBSCRIPTION",
    title: "ยืนยันการยกเลิกแพ็กเกจ",
    description: "การยกเลิกจะปิดสัญญาปัจจุบันและหยุดสิทธิ์ของร้าน กรุณาตรวจสอบข้อความลูกค้าก่อนดำเนินการ",
    confirmLabel: "ยกเลิกแพ็กเกจ",
    tone: "danger"
  },
  deactivate_store: {
    eyebrow: "STORE ACCESS",
    title: "ปิดร้านชั่วคราว?",
    description: "ข้อมูลร้านยังคงอยู่ครบ แต่ Store Control Plane จะถือว่าร้านนี้ไม่เปิดใช้งานจนกว่าจะเปิดกลับ",
    confirmLabel: "ปิดร้านชั่วคราว",
    tone: "warning"
  },
  reactivate_store: {
    eyebrow: "STORE ACCESS",
    title: "เปิดร้านกลับมาใช้งาน?",
    description: "ระบบจะเปิดสถานะร้านอีกครั้ง โดยสัญญาและสิทธิ์แพ็กเกจยังคงเป็นไปตามสถานะปัจจุบัน",
    confirmLabel: "เปิดร้าน",
    tone: "info"
  },
  delete_store: {
    eyebrow: "PERMANENT DELETE",
    title: "ยืนยันการลบร้านถาวร",
    description: "การดำเนินการนี้ย้อนกลับไม่ได้ และข้อมูลที่ผูกกับร้านอาจถูกลบตาม Foreign Key Cascade",
    confirmLabel: "ลบร้านถาวร",
    tone: "danger"
  }
};

const defaultCopy: Copy = {
  eyebrow: "CONFIRM ACTION",
  title: "ยืนยันการดำเนินการ",
  description: "ระบบจะบันทึกการเปลี่ยนแปลงและ Audit Log ทุกครั้ง",
  confirmLabel: "ยืนยัน",
  tone: "info"
};

export function useTenantActionConfirm() {
  const [pending, setPending] = useState<PendingConfirmation | null>(null);

  const confirmAction = useCallback((action: string, storeName: string) => new Promise<boolean>((resolve) => {
    setPending({ action, storeName, resolve });
  }), []);

  const finish = useCallback((result: boolean) => {
    setPending((current) => {
      current?.resolve(result);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [finish, pending]);

  const copy = useMemo(() => pending ? (actionCopy[pending.action] ?? defaultCopy) : defaultCopy, [pending]);

  const confirmationDialog = pending && typeof document !== "undefined" ? createPortal(
    <div className={styles.backdrop} data-tenant-action-confirm role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) finish(false); }}>
      <section className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby="tenant-confirm-title" aria-describedby="tenant-confirm-description">
        <div className={`${styles.icon} ${styles[copy.tone]}`}>{copy.tone === "danger" ? "!" : copy.tone === "warning" ? "!" : "✓"}</div>
        <div className={styles.content}>
          <span className={styles.eyebrow}>{copy.eyebrow}</span>
          <h3 id="tenant-confirm-title">{copy.title}</h3>
          <p id="tenant-confirm-description">{copy.description}</p>
          <div className={styles.storeBox}>
            <span>ร้านที่กำลังดำเนินการ</span>
            <strong>{pending.storeName || "—"}</strong>
          </div>
          <div className={styles.auditNote}>ทุกการเปลี่ยนแปลงสำคัญจะถูกบันทึกลง Audit Log พร้อมผู้ดำเนินการและเวลา</div>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.cancel} onClick={() => finish(false)}>ยกเลิก</button>
          <button type="button" className={`${styles.confirm} ${styles[`${copy.tone}Button`]}`} onClick={() => finish(true)} autoFocus>{copy.confirmLabel}</button>
        </div>
      </section>
    </div>
  , document.body) : null;

  return {
    confirmAction,
    confirmationDialog,
    isConfirming: Boolean(pending)
  };
}
