"use client";

import Link from "next/link";
import {CustomAgreementHistory} from "./custom-agreement-history";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useItAccess } from "@/components/layout/app-shell";

type PackagePrice = {
  id: string;
  code: string;
  name: string;
  monthly_price: number | null;
  yearly_price: number | null;
  quota_mode: string;
};
type PaymentRequest = {
  id: string;
  request_type: string;
  requested_package_id: string | null;
  requested_package_name: string;
  requested_package_code: string;
  amount_reported: number | null;
  currency: string | null;
  status: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  has_evidence: boolean;
  slip_url: string | null;
  kind: string;
  billing_interval: string;
  expected_amount: number | null;
  transfer_reference: string;
  payer_name: string;
  transfer_at: string;
  note: string;
  source: string;
  evidence_source: string;
  evidence_attached_at: string;
  evidence_source_note: string;
  auto_check_status: string;
  auto_check_reason: string | null;
  provisional_access_granted_at: string | null;
  provisional_access_expires_at: string | null;
  provisional_access_revoked_at: string | null;
};
type Receipt = {
  id: string;
  payment_request_id: string;
  billing_cycle_id: string;
  receipt_number: string;
  issued_at: string;
  amount: number;
  currency: string;
  package_id: string;
  package_code: string;
  package_name: string;
  billing_interval: string;
  period_start: string;
  period_end: string;
  correction_note: string | null;
  voided_at: string | null;
  voided: boolean;
};
type History = {
  store: {
    id: string;
    code: string | null;
    name: string;
    display_name: string | null;
    owner_name: string | null;
    billing_email: string | null;
  };
  contract: {
    id: string;
    package_id: string;
    package_name: string;
    package_code: string;
    billing_interval: string | null;
    status: string;
    started_at: string | null;
    ended_at: string | null;
    amount_per_cycle: number | null;
    currency: string | null;
    effective_expires_at: string | null;
    lifecycle_status: string;
    access_locked: boolean;
  } | null;
  packages: PackagePrice[];
  custom_payment_terms_version?: number | null;
  custom_payment_prices?: {package_id:string;monthly_price:number;yearly_price:number} | null;
  current_due: {
    kind:string;status:string;payable_now:boolean;days_until_due:number|null;due_at:string|null;
    next_period_start:string|null;next_period_end:string|null;amount_due:number;amount_paid:number;outstanding:number;
    currency:string;billing_interval:string;package_name:string;open_request_status:string|null;
  } | null;
  cycles: {
    id: string;
    period_start: string;
    period_end: string;
    amount_due: number;
    amount_paid: number;
    status: string;
    created_at: string;
    package_id: string;
    package_name: string;
    package_code: string;
  }[];
  payment_requests: PaymentRequest[];
  approval_events: {
    id: string;
    payment_request_id: string | null;
    action: string;
    from_status: string | null;
    to_status: string | null;
    created_at: string;
  }[];
  receipts: Receipt[];
  summary: {
    total_paid: number;
    monthly_paid: number;
    yearly_paid: number;
    receipt_count: number;
    monthly_count: number;
    yearly_count: number;
    pending_request_count: number;
    paid_cycle_count: number;
  };
};
type Envelope = { data?: History; error?: { message?: string } };
type SettleEnvelope = {
  data?: {
    settlement?: { receipt_number?: string };
    email_delivery?: { status?: string; message?: string };
  };
  error?: { message?: string };
};
type SettlementDraft = {
  bank_transaction_reference: string;
  bank_received_date: string;
  bank_received_time: string;
  amount_received: string;
  confirmed_bank_receipt: boolean;
};

type WorkspacePanel = "pending" | "payments" | "cycles" | "history" | "audit" | "summary" | "first-payment" | null;

function WorkspaceModal({ title, description, onClose, children }: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return <div
    className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-5"
    role="presentation"
    onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
    <section role="dialog" aria-modal="true" aria-label={title}
      className="flex max-h-[calc(100dvh-24px)] w-full max-w-[1180px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[92dvh]">
      <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-lg font-black text-slate-900 sm:text-xl">{title}</h2>
          {description ? <p className="mt-1 text-sm leading-6 text-slate-500">{description}</p> : null}
        </div>
        <button type="button" onClick={onClose} aria-label="ปิดหน้าต่าง"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-xl font-bold text-slate-500 hover:bg-slate-50">
          ×
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-6">{children}</div>
      <footer className="flex shrink-0 justify-end border-t border-slate-200 px-5 py-3 sm:px-6">
        <button type="button" onClick={onClose}
          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
          ปิด
        </button>
      </footer>
    </section>
  </div>;
}

const REQUEST_STATUS: Record<string,string> = {
  pending: "รอตรวจสอบ",
  under_review: "กำลังตรวจสอบ",
  approved: "อนุมัติแล้ว",
  rejected: "ไม่อนุมัติ",
  cancelled: "ยกเลิก"
};
const SERVICE_STATUS: Record<string,string> = {
  trial: "ทดลองใช้",
  active: "ใช้งานอยู่",
  grace: "ช่วงผ่อนผัน",
  expired: "หมดอายุ",
  suspended: "ระงับ",
  cancelled: "ยกเลิก"
};

/**
 * IT settlement dates use the bank statement's Thailand wall-clock time.
 * Do not parse an incomplete datetime-local value or silently use browser
 * timezone: that can shift the credit date on an overseas support computer.
 */
function parseBankReceivedAt(date:string,time:string):string|null {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time))return null;
  const ms=Date.parse(`${date}T${time}:00+07:00`);
  if(!Number.isFinite(ms))return null;
  const roundtrip=new Date(ms+7*3600_000).toISOString().slice(0,16);
  if(roundtrip!==`${date}T${time}`)return null;
  if(ms>Date.now()+3600_000||ms<Date.now()-2*365.25*86400_000)return null;
  return new Date(ms).toISOString();
}
function formatDateTime(value: string | null) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Bangkok"
  }).format(parsed);
}
function formatDate(value: string | null) {
  if (!value) return "—";
  const parsed = new Date(value.length === 10 ? value + "T12:00:00+07:00" : value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeZone: "Asia/Bangkok"
  }).format(parsed);
}
function formatMoney(value: number | null, currency = "THB") {
  return value == null || !Number.isFinite(Number(value))
    ? "—"
    : new Intl.NumberFormat("th-TH", { style: "currency", currency: currency || "THB" }).format(Number(value));
}
function dueStatusLabel(status:string){
  const labels:Record<string,string>={open:"รอชำระ",overdue:"เกินกำหนด",upcoming:"ยังไม่ถึงกำหนด",pending:"รอดำเนินการ",under_review:"รอตรวจสอบการชำระ",trial:"ทดลองใช้",trial_due:"Trial ใกล้หมด",prepaid:"ชำระล่วงหน้าแล้ว",not_payable:"ไม่เรียกเก็บ"};
  return labels[status]||status||"—";
}
function billingLabel(value: string | null) {
  return value === "yearly" ? "รายปี" : value === "monthly" ? "รายเดือน" : "—";
}
function amountDifference(row: PaymentRequest) {
  if (row.amount_reported == null || row.expected_amount == null) return null;
  return Number(row.amount_reported) - Number(row.expected_amount);
}

export function SubscriptionPaymentHistory({ tenantId }: { tenantId: string }) {
  const { canDelete } = useItAccess();
  const [history, setHistory] = useState<History | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [chatSlipFiles, setChatSlipFiles] = useState<Record<string, File | null>>({});
  const [chatSlipNotes, setChatSlipNotes] = useState<Record<string, string>>({});
  const [chatSlipFeedback, setChatSlipFeedback] = useState<{ id: string; message: string; success: boolean } | null>(null);
  const [notes, setNotes] = useState<Record<string,string>>({});
  const [settlementDrafts, setSettlementDrafts] = useState<Record<string,SettlementDraft>>({});
  const [settlementErrors, setSettlementErrors] = useState<Record<string,string>>({});
  const [annualPriceDrafts, setAnnualPriceDrafts] = useState<Record<string,string>>({});
  const [savingPackageId, setSavingPackageId] = useState("");
  const [activePanel, setActivePanel] = useState<WorkspacePanel>(null);
  const [firstPackageId, setFirstPackageId] = useState("");
  const [firstBillingInterval, setFirstBillingInterval] = useState<"monthly" | "yearly">("monthly");
  const [firstPaymentNote, setFirstPaymentNote] = useState("");
  const [creatingFirstPayment, setCreatingFirstPayment] = useState(false);

  const reload = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(
      "/api/it-admin/v1/subscription-payments/history/" + encodeURIComponent(tenantId),
      { cache: "no-store", signal }
    );
    const json = await response.json() as Envelope;
    if (!response.ok || !json.data) throw new Error(json.error?.message || "โหลดรายละเอียดการชำระแพ็กเกจไม่สำเร็จ");
    setHistory(json.data);
    setAnnualPriceDrafts(Object.fromEntries(
      json.data.packages.map((pkg) => [pkg.id, pkg.yearly_price && pkg.yearly_price > 0 ? String(pkg.yearly_price) : ""])
    ));
    const preferredPackageId = json.data.contract?.package_id ||
      json.data.packages.find((pkg) => pkg.code !== "custom" && (pkg.monthly_price ?? 0) > 0)?.id ||
      json.data.packages[0]?.id || "";
    setFirstPackageId(preferredPackageId);
    const preferredPrices = json.data.custom_payment_prices;
    const hasPreferredCustomPrices = preferredPrices?.package_id === preferredPackageId;
    const monthlyOnly = hasPreferredCustomPrices && preferredPrices.monthly_price > 0 && preferredPrices.yearly_price <= 0;
    const yearlyOnly = hasPreferredCustomPrices && preferredPrices.monthly_price <= 0 && preferredPrices.yearly_price > 0;
    setFirstBillingInterval(!monthlyOnly && (yearlyOnly || json.data.contract?.billing_interval === "yearly") ? "yearly" : "monthly");
    return json.data;
  }, [tenantId]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        await reload(controller.signal);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "ไม่สามารถโหลดข้อมูล");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [reload]);

  const receiptByRequest = useMemo(
    () => new Map((history?.receipts ?? []).map((row) => [row.payment_request_id, row])),
    [history?.receipts]
  );
  const openRequests = useMemo(
    () => (history?.payment_requests ?? []).filter((row) => ["pending","under_review"].includes(row.status)),
    [history?.payment_requests]
  );
  const completedRequests = useMemo(
    () => (history?.payment_requests ?? []).filter((row) => !["pending","under_review"].includes(row.status)),
    [history?.payment_requests]
  );
  const firstPackage = useMemo(
    () => history?.packages.find((pkg) => pkg.id === firstPackageId) ?? null,
    [history?.packages, firstPackageId]
  );
  const firstIsCustom = firstPackage?.code === "custom" || firstPackage?.quota_mode === "custom";
  const firstCustomPrices = firstIsCustom && history?.custom_payment_prices?.package_id === firstPackage?.id
    ? history?.custom_payment_prices : null;
  const firstMonthlyPrice = firstIsCustom ? firstCustomPrices?.monthly_price ?? 0 : firstPackage?.monthly_price ?? 0;
  const firstYearlyPrice = firstIsCustom ? firstCustomPrices?.yearly_price ?? 0 : firstPackage?.yearly_price ?? 0;
  const firstExpectedAmount = Number(firstBillingInterval === "yearly" ? firstYearlyPrice : firstMonthlyPrice);
  const isInternalDemo = history?.contract?.lifecycle_status === "sales_demo";
  const canCreatePaymentRequest = Boolean(history) && !isInternalDemo && openRequests.length === 0 &&
    Boolean(firstPackageId) && Number.isFinite(firstExpectedAmount) && firstExpectedAmount > 0;

  useEffect(() => {
    if (!activePanel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActivePanel(null);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activePanel]);

  function draftFor(row: PaymentRequest): SettlementDraft {
    return settlementDrafts[row.id] ?? {
      bank_transaction_reference: "",
      // IT must select BOTH the actual bank date and bank time independently;
      // customer-reported transfer_at is not proof of bank settlement.
      bank_received_date: "",
      bank_received_time: "",
      amount_received: row.expected_amount != null
        ? Number(row.expected_amount).toFixed(2)
        : row.amount_reported != null ? Number(row.amount_reported).toFixed(2) : "",
      confirmed_bank_receipt: false
    };
  }

  function patchDraft(row: PaymentRequest, patch: Partial<SettlementDraft>) {
    const current = draftFor(row);
    setSettlementDrafts((value) => ({ ...value, [row.id]: { ...current, ...patch } }));
    setSettlementErrors((value)=>({...value,[row.id]:""}));
  }

  async function review(requestId: string, action: "under_review" | "reject", reopening = false) {
    const note = reopening
      ? (window.prompt("เหตุผลการเปิดคำขอที่เคยปฏิเสธ เพื่อดำเนินการตรวจสอบยอดเงินกับธนาคารอีกครั้ง") || "").trim()
      : (notes[requestId] || "").trim();
    if(reopening && note.length<8){
      setError("กรุณาระบุเหตุผลการเปิดตรวจสอบใหม่อย่างน้อย 8 ตัวอักษร");
      return;
    }
    if (action === "reject" && !note) {
      setError("กรุณาระบุเหตุผลที่ไม่อนุมัติ");
      return;
    }
    setBusyId(requestId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        "/api/it-admin/v1/subscription-payments/review/" + encodeURIComponent(requestId),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, note })
        }
      );
      const json = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(json.error?.message || "ไม่สามารถปรับสถานะคำขอ");
      await reload();
      setNotice(action === "reject" ? "บันทึกไม่อนุมัติคำขอแล้ว" : "รับเรื่องเข้าตรวจสอบแล้ว");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ดำเนินการไม่สำเร็จ");
    } finally {
      setBusyId("");
    }
  }

  function annualSuggestion(pkg: PackagePrice, discountPercent = 0) {
    if (!pkg.monthly_price || pkg.monthly_price <= 0) return "";
    const base = Number(pkg.monthly_price) * 12;
    const discount = Math.max(0, Math.min(100, discountPercent));
    return (base * (1 - discount / 100)).toFixed(2);
  }

  async function saveAnnualPrice(pkg: PackagePrice) {
    if (pkg.code === "custom") {
      setError("แพ็กเกจ CUSTOM ใช้ราคาตามสัญญาร้านค้า ไม่ควรกำหนดราคาปีแบบกลาง");
      return;
    }
    const raw = (annualPriceDrafts[pkg.id] || "").trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value <= 0 || value > 10_000_000) {
      setError("กรุณากรอกราคารายปีที่มากกว่า 0 บาท");
      return;
    }
    setSavingPackageId(pkg.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/it-admin/v1/packages/" + encodeURIComponent(pkg.id), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          yearly_price: Number(value.toFixed(2)),
          reason: "subscription_billing_workspace_annual_price"
        })
      });
      const json = await response.json() as { data?: unknown; error?: { message?: string } };
      if (!response.ok || !json.data) {
        throw new Error(json.error?.message || "บันทึกราคารายปีไม่สำเร็จ");
      }
      await reload();
      setNotice("บันทึกราคารายปี " + pkg.name + " เป็น " + formatMoney(value) + " แล้ว · ฝั่ง CpIPOS จะอ่านราคานี้จาก CpiPOS-001");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "บันทึกราคารายปีไม่สำเร็จ");
    } finally {
      setSavingPackageId("");
    }
  }

  async function mutateAdminRecord(kind:"request"|"cycle"|"receipt", id:string, method:"PATCH"|"DELETE",
    payload:Record<string,unknown>, successMessage:string) {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const response=await fetch("/api/it-admin/v1/subscription-payments/records/"+kind+"/"+encodeURIComponent(id),{
        method,headers:{"content-type":"application/json"},body:JSON.stringify(payload)
      });
      const json=await response.json() as {data?:unknown;error?:{message?:string}};
      if(!response.ok) throw new Error(json.error?.message||"ไม่สามารถแก้ไขข้อมูลได้");
      await reload();
      setNotice(successMessage);
    } catch(cause) {
      setError(cause instanceof Error ? cause.message : "ไม่สามารถแก้ไขข้อมูลได้");
    } finally {
      setBusyId("");
    }
  }

  async function editRequestRecord(row:PaymentRequest) {
    if(row.status==="approved"){ setError("รายการที่อนุมัติและ Settlement แล้วแก้ไขไม่ได้"); return; }
    const amount=window.prompt("ยอดที่ร้านแจ้ง (บาท)", row.amount_reported==null?"":String(row.amount_reported));
    if(amount===null) return;
    const reviewNote=window.prompt("หมายเหตุ IT / ผลตรวจสอบ", row.review_note||"");
    if(reviewNote===null) return;
    const note=window.prompt("หมายเหตุรายการ", row.note||"");
    if(note===null) return;
    await mutateAdminRecord("request",row.id,"PATCH",{
      amount_reported:amount.trim()===""?null:Number(amount),review_note:reviewNote,note
    },"แก้ไขคำขอชำระเงินแล้ว");
  }

  async function deleteRequestRecord(row:PaymentRequest) {
    if(row.status==="approved"){ setError("รายการที่อนุมัติและ Settlement แล้วลบไม่ได้"); return; }
    const reason=window.prompt("ระบุเหตุผลที่ลบรายการ","");
    if(!reason?.trim()) return;
    if(!window.confirm("ยืนยันลบคำขอนี้? การลบทำได้เฉพาะรายการที่ยังไม่ Settlement")) return;
    await mutateAdminRecord("request",row.id,"DELETE",{reason},"ลบคำขอที่ยังไม่ Settlement แล้ว");
  }

  async function editCycleRecord(row:History["cycles"][number]) {
    if(row.status==="paid" || Number(row.amount_paid)>0){ setError("รอบบิลที่ชำระแล้วแก้ไขไม่ได้"); return; }
    const start=window.prompt("วันเริ่มรอบ YYYY-MM-DD",row.period_start);
    if(start===null) return;
    const end=window.prompt("วันสิ้นสุดรอบ YYYY-MM-DD",row.period_end);
    if(end===null) return;
    const amountDue=window.prompt("ยอดเรียกเก็บ",String(row.amount_due));
    if(amountDue===null) return;
    await mutateAdminRecord("cycle",row.id,"PATCH",{period_start:start,period_end:end,amount_due:Number(amountDue)},
      "แก้ไขรอบบิลที่ยังไม่ชำระแล้ว");
  }

  async function deleteCycleRecord(row:History["cycles"][number]) {
    if(row.status==="paid" || Number(row.amount_paid)>0){ setError("รอบบิลที่ชำระแล้วลบไม่ได้"); return; }
    const reason=window.prompt("ระบุเหตุผลที่ลบรอบบิล","");
    if(!reason?.trim()) return;
    if(!window.confirm("ยืนยันลบรอบบิลที่ยังไม่ชำระนี้?")) return;
    await mutateAdminRecord("cycle",row.id,"DELETE",{reason},"ลบรอบบิลที่ยังไม่ชำระแล้ว");
  }

  async function editReceiptRecord(row:Receipt) {
    const note=window.prompt("หมายเหตุแก้ไขเอกสาร (ต้นฉบับใบเสร็จจะไม่ถูกแก้ไข)",row.correction_note||"");
    if(note===null) return;
    await mutateAdminRecord("receipt",row.id,"PATCH",{correction_note:note},
      "บันทึกหมายเหตุแก้ไขใบเสร็จแล้ว โดยไม่เปลี่ยนต้นฉบับ");
  }

  async function voidReceiptRecord(row:Receipt) {
    if(row.voided){ setError("ใบเสร็จนี้ถูกยกเลิกเอกสารแล้ว"); return; }
    const reason=window.prompt("ระบุเหตุผลที่ยกเลิกใบเสร็จ","");
    if(!reason?.trim()) return;
    if(!window.confirm("ยืนยันยกเลิกใบเสร็จ? ระบบจะไม่ลบหลักฐานการรับเงินจริงและ Settlement")) return;
    await mutateAdminRecord("receipt",row.id,"DELETE",{reason},
      "ยกเลิกใบเสร็จแล้ว โดยเก็บต้นฉบับและ Audit ไว้");
  }
  async function sendPaymentEmail(row:Receipt) {
    if (row.voided) { setError("ใบเสร็จนี้ถูกยกเลิกเอกสารแล้ว จึงไม่ส่งอีเมลยืนยันการชำระ"); return; }
    setBusyId(row.id); setError(""); setNotice("");
    try {
      const response = await fetch("/api/it-admin/v1/customer-emails/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event_type: "payment_confirmation", source_id: row.id })
      });
      const json = await response.json().catch(() => null) as {
        data?: { delivery?: { status?: string; message?: string } };
        error?: { message?: string };
      } | null;
      if (!response.ok || !json?.data?.delivery) {
        throw new Error(json?.error?.message || "ส่งอีเมลยืนยันการชำระไม่สำเร็จ");
      }
      const delivery = json.data.delivery;
      if (delivery.status === "sent") setNotice("ส่งอีเมลยืนยันการชำระให้ลูกค้าแล้ว");
      else if (delivery.status === "already_sent") setNotice("อีเมลยืนยันรายการนี้เคยส่งสำเร็จแล้ว ระบบจึงไม่ส่งซ้ำ");
      else setError(delivery.message || "ระบบยังไม่สามารถส่งอีเมลยืนยันการชำระได้");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ส่งอีเมลยืนยันการชำระไม่สำเร็จ");
    } finally {
      setBusyId("");
    }
  }

  async function createFirstPaymentRequest() {
    if (!history || !canCreatePaymentRequest || !firstPackage) {
      if (openRequests.length > 0) {
        setError("ร้านนี้มีรายการชำระที่รอตรวจสอบอยู่แล้ว กรุณาเปิดเมนูตรวจสอบรายการรออนุมัติ");
        setActivePanel("pending");
      } else {
        setError(isInternalDemo
          ? "บัญชีทดสอบภายในไม่สร้างรายการรับชำระแพ็กเกจ"
          : "กรุณาเลือกแพ็กเกจและรอบชำระที่มีราคาก่อนสร้างรายการ");
      }
      return;
    }

    setCreatingFirstPayment(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/it-admin/v1/tenants/" + encodeURIComponent(tenantId) + "/control", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "prepare_paid_package",
          package_id: firstPackage.id,
          billing_cycle: firstBillingInterval,
          ...(firstIsCustom ? {expected_custom_terms_version: history.custom_payment_terms_version} : {}),
          admin_reason: firstPaymentNote.trim()
        })
      });
      const json = await response.json() as { data?: unknown; error?: { message?: string } };
      if (!response.ok || !json.data) {
        throw new Error(json.error?.message || "สร้างรายการชำระไม่สำเร็จ");
      }
      await reload();
      setFirstPaymentNote("");
      setNotice((history.summary.receipt_count === 0 ? "สร้างรายการชำระรอบแรก" : "สร้างรายการชำระ") +
        "แล้ว · รอร้านแนบสลิป/แจ้งชำระ และรอ IT ตรวจเงินเข้าจริงก่อนออกใบเสร็จ");
      setActivePanel("pending");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "สร้างรายการชำระไม่สำเร็จ");
    } finally {
      setCreatingFirstPayment(false);
    }
  }


  async function uploadChatSlip(row: PaymentRequest) {
    const slip = chatSlipFiles[row.id];
    if (!slip) {
      setChatSlipFeedback({ id: row.id, message: "กรุณาเลือกรูปสลิปจากแชทของลูกค้าก่อน", success: false });
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(slip.type) ||
        slip.size === 0 || slip.size > 4 * 1024 * 1024) {
      setChatSlipFeedback({ id: row.id, message: "รองรับ JPG, PNG หรือ WebP ขนาดไม่เกิน 4 MB", success: false });
      return;
    }

    setBusyId(row.id);
    setChatSlipFeedback(null);
    let uploaded = false;
    try {
      const form = new FormData();
      form.set("slip", slip);
      form.set("source_note", chatSlipNotes[row.id] || "");
      const response = await fetch(
        "/api/it-admin/v1/subscription-payments/evidence/" + encodeURIComponent(row.id),
        { method: "POST", body: form }
      );
      const json = await response.json() as {
        data?: { evidence_attached?: boolean; requires_manual_bank_verification?: boolean };
        error?: { message?: string };
      };
      if (!response.ok || !json.data?.evidence_attached) {
        throw new Error(json.error?.message || "ไม่สามารถแนบสลิปจากแชทได้");
      }
      uploaded = true;
      setChatSlipFiles((current) => ({ ...current, [row.id]: null }));
      setChatSlipNotes((current) => ({ ...current, [row.id]: "" }));
      await reload();
      setChatSlipFeedback({
        id: row.id,
        message: "แนบสลิปในคำขอเดิมแล้ว · ยังต้องตรวจเงินเข้าบัญชีบริษัทจริงก่อนอนุมัติและออกใบเสร็จ",
        success: true
      });
    } catch (cause) {
      setChatSlipFeedback({
        id: row.id,
        message: uploaded
          ? "แนบสลิปสำเร็จแล้ว แต่รีเฟรชข้อมูลไม่สำเร็จ กรุณากดรีเฟรชรายการ (ไม่ต้องส่งไฟล์ซ้ำ)"
          : cause instanceof Error ? cause.message : "อัปโหลดหลักฐานไม่สำเร็จ",
        success: uploaded
      });
    } finally {
      setBusyId("");
    }
  }

  async function settle(row: PaymentRequest) {
    const draft = draftFor(row);
    const amount = Number(draft.amount_received);
    const actualReceivedAt=parseBankReceivedAt(draft.bank_received_date,draft.bank_received_time);
    const rejectForm=(reason:string)=>{
      setSettlementErrors((prev)=>({...prev,[row.id]:reason}));
      setError(reason);
    };
    if (row.kind !== "payment_notice") {
      rejectForm("ยังอนุมัติไม่ได้ รายการนี้ต้องเป็นการแจ้งชำระเงินจริงก่อน");
      return;
    }
    if (!draft.confirmed_bank_receipt) {
      rejectForm("กรุณายืนยันว่าได้ตรวจสอบเงินเข้าบัญชีบริษัทจากรายการธนาคารแล้ว");
      return;
    }
    if (!draft.bank_transaction_reference.trim()) {
      rejectForm("กรุณากรอกเลขอ้างอิงจากรายการเดินบัญชีธนาคาร");return;
    }
    if(!actualReceivedAt) {
      rejectForm("กรุณาเลือกวันและกรอกเวลาเงินเข้าจริงเป็นชั่วโมง:นาที (เช่น 13:25) ให้ครบตามรายการธนาคาร");return;
    }
    if(!Number.isFinite(amount)||amount<=0) {
      rejectForm("กรุณากรอกยอดที่เข้าบัญชีจริงให้ถูกต้อง");return;
    }
    if(row.expected_amount!=null && Math.abs(amount-Number(row.expected_amount))>=0.005){
      rejectForm("ยอดเงินเข้าจริงไม่ตรงกับยอดแจ้งชำระแพ็กเกจ โปรดตรวจสอบยอดกับธนาคารก่อนอนุมัติ");return;
    }

    setBusyId(row.id);
    setSettlementErrors((prev)=>({...prev,[row.id]:""}));
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        "/api/it-admin/v1/subscription-payments/settle/" + encodeURIComponent(row.id),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            bank_transaction_reference: draft.bank_transaction_reference.trim(),
            bank_received_at: actualReceivedAt,
            amount_received: Number(amount.toFixed(2)),
            note: (notes[row.id] || "").trim(),
            confirmed_bank_receipt: true
          })
        }
      );
      const json = await response.json() as SettleEnvelope;
      if (!response.ok || !json.data?.settlement) {
        throw new Error(json.error?.message || "อนุมัติรับเงินและต่อแพ็กเกจไม่สำเร็จ");
      }
      await reload();
      const receiptNo = json.data.settlement.receipt_number || "";
      const baseNotice = receiptNo
        ? "อนุมัติแล้ว · ต่อแพ็กเกจและออกใบเสร็จ " + receiptNo + " สำเร็จ"
        : "อนุมัติแล้ว · ต่อแพ็กเกจและออกใบเสร็จสำเร็จ";
      const mail = json.data.email_delivery;
      if (mail?.status === "sent") setNotice(baseNotice + " · ส่งอีเมลยืนยันให้ลูกค้าแล้ว");
      else if (mail?.status === "already_sent") setNotice(baseNotice + " · อีเมลยืนยันรายการนี้เคยส่งแล้ว");
      else if (mail?.status === "automatic_disabled") setNotice(baseNotice + " · ปิดการส่งอีเมลอัตโนมัติ");
      else {
        setNotice(baseNotice);
        if (mail?.message) setError("รับชำระและออกใบเสร็จสำเร็จ แต่อีเมลยังไม่ส่ง: " + mail.message);
      }
    } catch (cause) {
      const msg=cause instanceof Error ? cause.message : "ยืนยันรายการไม่สำเร็จ";
      setSettlementErrors((prev)=>({...prev,[row.id]:msg}));
      setError(msg);
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="space-y-5 px-5 py-6 md:px-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/it-admin/subscription-payments"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-blue-700 shadow-sm">
          ← กลับตารางชำระแพ็กเกจ
        </Link>
        <button type="button" onClick={() => void reload()} disabled={loading}
          className="rounded-lg border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 disabled:opacity-50">
          รีเฟรชข้อมูล
        </button>
      </div>

      <header className="rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 to-white p-5 shadow-sm">
        <p className="text-xs font-bold tracking-[0.14em] text-blue-600">SUBSCRIPTION PAYMENT REVIEW / CpiPOS-001</p>
        <h1 className="mt-1 text-2xl font-black text-slate-900">ตรวจสอบการชำระและต่อแพ็กเกจ</h1>
        <p className="mt-2 text-sm text-slate-600">
          {history
            ? (history.store.display_name || history.store.name) + " · " + (history.store.code || "ไม่มีรหัสร้าน")
            : "โหลดข้อมูลร้านและรายการชำระจากฐานข้อมูลกลาง"}
        </p>
      </header>

      {loading ? <p className="rounded-xl bg-white p-5 text-sm text-slate-500">กำลังโหลดข้อมูล...</p> : null}
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</p> : null}
      {notice ? <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-700">{notice}</p> : null}

      {history ? <>
        {(history.packages.some(pkg=>pkg.id===history.contract?.package_id && pkg.code==="custom") || history.payment_requests.some(row=>row.requested_package_code==="custom")) ? <CustomAgreementHistory tenantId={tenantId} refreshKey={history.receipts.map(row=>row.id).join(",")} /> : null}
        <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold text-slate-500">แพ็กเกจปัจจุบัน</p>
            <strong className="mt-2 block text-xl text-slate-900">{history.contract?.package_name || "ยังไม่มีแพ็กเกจ"}</strong>
            <p className="mt-1 text-sm text-slate-500">{billingLabel(history.contract?.billing_interval ?? null)} · {SERVICE_STATUS[history.contract?.lifecycle_status || ""] || history.contract?.lifecycle_status || "—"}</p>
          </article>
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold text-slate-500">ค่าบริการต่อรอบปัจจุบัน</p>
            <strong className="mt-2 block text-xl text-slate-900">{formatMoney(history.contract?.amount_per_cycle ?? null, history.contract?.currency || "THB")}</strong>
            <p className="mt-1 text-sm text-slate-500">หมดอายุ {formatDate(history.contract?.effective_expires_at ?? null)}</p>
          </article>
          <article className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
            <p className="text-xs font-semibold text-emerald-700">ยอดรับชำระสะสม</p>
            <strong className="mt-2 block text-xl text-emerald-900">{formatMoney(history.summary.total_paid)}</strong>
            <p className="mt-1 text-sm text-emerald-700">{history.summary.receipt_count} ใบเสร็จ · {history.summary.paid_cycle_count} รอบบิลชำระแล้ว</p>
          </article>
          <article className="rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-sm">
            <p className="text-xs font-semibold text-amber-700">รอตรวจสอบ</p>
            <strong className="mt-2 block text-xl text-amber-900">{history.summary.pending_request_count} รายการ</strong>
            <p className="mt-1 text-sm text-amber-700">ต้องยืนยันเงินเข้าธนาคารก่อนอนุมัติ</p>
          </article>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-black text-slate-900">เมนูจัดการการชำระแพ็กเกจ</h2>
              <p className="mt-1 text-sm text-slate-500">
                กดเมนูเพื่อเปิด POP UP เฉพาะข้อมูลที่ต้องการ ลดความยาวของหน้า และใช้ข้อมูล CpiPOS-001 ชุดเดียวกับฝั่ง POS
              </p>
            </div>
            <button type="button"
              onClick={() => setActivePanel("first-payment")}
              disabled={isInternalDemo || openRequests.length > 0}
              className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-black text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-45">
              {history.summary.receipt_count === 0 ? "＋ สร้างรายการชำระรอบแรก" : "＋ สร้างรายการชำระใหม่"}
            </button>
          </div>

          {openRequests.length > 0 ? <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <div>
              <strong className="text-sm text-amber-900">มีรายการชำระรอตรวจสอบ {openRequests.length} รายการ</strong>
              <p className="mt-0.5 text-xs text-amber-800">ต้องจัดการรายการเดิมก่อนจึงจะสร้างรายการใหม่ได้</p>
            </div>
            <button type="button" onClick={() => setActivePanel("pending")}
              className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white">
              เปิดตรวจสอบรายการ
            </button>
          </div> : null}

          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {[
              ["pending","ตรวจสอบรายการรออนุมัติ",openRequests.length + " รายการเปิดอยู่","amber"],
              ["payments","ตารางการชำระและต่อแพ็กเกจแต่ละครั้ง",history.receipts.length + " ใบเสร็จ","blue"],
              ["cycles","รอบบิลแพ็กเกจ",history.cycles.length + " รอบบิล","violet"],
              ["history","ประวัติคำขอและผลตรวจสอบ",completedRequests.length + " รายการปิด","slate"],
              ["audit","Audit การอนุมัติ / ไม่อนุมัติ",history.approval_events.length + " เหตุการณ์","rose"],
              ["summary","สรุปยอดชำระ",formatMoney(history.summary.total_paid),"emerald"]
            ].map(([key,label,detail,tone]) => <button type="button" key={key}
              onClick={() => setActivePanel(key as WorkspacePanel)}
              className={"flex min-h-[74px] items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition hover:-translate-y-0.5 hover:shadow-sm " +
                (tone === "amber" ? "border-amber-200 bg-amber-50/70" :
                 tone === "blue" ? "border-blue-200 bg-blue-50/70" :
                 tone === "violet" ? "border-violet-200 bg-violet-50/70" :
                 tone === "rose" ? "border-rose-200 bg-rose-50/60" :
                 tone === "emerald" ? "border-emerald-200 bg-emerald-50/70" :
                 "border-slate-200 bg-slate-50")}>
              <span className="min-w-0">
                <strong className="block text-sm font-extrabold text-slate-900">{label}</strong>
                <span className="mt-1 block text-xs text-slate-500">{detail}</span>
              </span>
              <span className="text-lg font-bold text-slate-400" aria-hidden>→</span>
            </button>)}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-black text-slate-900">ราคาแพ็กเกจ</h2>
              <p className="mt-1 text-sm text-slate-500">ใช้ตรวจสอบยอดที่ร้านแจ้งก่อนอนุมัติ รายเดือนและรายปีอ่านจากแพ็กเกจจริงใน CpiPOS-001</p>
            </div>
            <span className="text-xs font-semibold text-slate-500">เจ้าของร้าน: {history.store.owner_name || "—"} · {history.store.billing_email || "ไม่มีอีเมล"}</span>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {history.packages.map((pkg) => {
              const current = history.contract?.package_id === pkg.id;
              return <article key={pkg.id}
                className={"rounded-xl border p-4 " + (current ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-slate-50/60")}>
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-base text-slate-900">{pkg.name}</strong>
                  {current ? <span className="rounded-full bg-blue-600 px-2 py-1 text-[11px] font-bold text-white">แพ็กเกจปัจจุบัน</span> : null}
                </div>
                <p className="mt-1 text-xs uppercase text-slate-500">{pkg.code}</p>
                <dl className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-white p-3">
                    <dt className="text-xs text-slate-500">รายเดือน</dt>
                    <dd className="mt-1 font-extrabold text-slate-900">{pkg.monthly_price && pkg.monthly_price > 0 ? formatMoney(pkg.monthly_price) : "ยังไม่กำหนด"}</dd>
                  </div>
                  <div className="rounded-lg bg-white p-3">
                    <dt className="text-xs text-slate-500">รายปี</dt>
                    <dd className="mt-1 font-extrabold text-slate-900">{pkg.yearly_price && pkg.yearly_price > 0 ? formatMoney(pkg.yearly_price) : "ยังไม่กำหนด"}</dd>
                  </div>
                </dl>
                {pkg.code !== "custom" ? <div className="mt-3 rounded-xl border border-blue-100 bg-white p-3">
                  <p className="text-xs font-bold text-blue-700">ตั้งราคารายปีสำหรับ POS</p>
                  <p className="mt-1 text-[11px] leading-5 text-slate-500">
                    ตัวเลขแนะนำด้านล่างเป็นเพียงเครื่องช่วยคำนวณ ยังไม่เปลี่ยนราคาจริงจนกด “บันทึกราคารายปี”
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button"
                      onClick={() => setAnnualPriceDrafts((current) => ({ ...current, [pkg.id]: annualSuggestion(pkg, 0) }))}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700">
                      12 เดือน {annualSuggestion(pkg, 0) ? "· " + formatMoney(Number(annualSuggestion(pkg, 0))) : ""}
                    </button>
                    <button type="button"
                      onClick={() => setAnnualPriceDrafts((current) => ({ ...current, [pkg.id]: annualSuggestion(pkg, 10) }))}
                      className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                      ตัวอย่างลด 10% {annualSuggestion(pkg, 10) ? "· " + formatMoney(Number(annualSuggestion(pkg, 10))) : ""}
                    </button>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input type="number" min="0.01" max="10000000" step="0.01"
                      aria-label={"ราคารายปี " + pkg.name}
                      value={annualPriceDrafts[pkg.id] ?? ""}
                      onChange={(event) => setAnnualPriceDrafts((current) => ({ ...current, [pkg.id]: event.target.value }))}
                      placeholder="กรอกราคารายปี (บาท)"
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <button type="button" disabled={Boolean(savingPackageId)}
                      onClick={() => void saveAnnualPrice(pkg)}
                      className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                      {savingPackageId === pkg.id ? "กำลังบันทึก..." : "บันทึกราคารายปี"}
                    </button>
                  </div>
                </div> : <p className="mt-3 rounded-lg bg-violet-50 p-2 text-xs text-violet-700">
                  CUSTOM ใช้ราคาตามสัญญาของแต่ละร้าน ไม่กำหนดราคารายปีแบบกลาง
                </p>}
              </article>;
            })}
          </div>
        </section>

        

        {activePanel === "first-payment" ? <WorkspaceModal
          title={history.summary.receipt_count === 0 ? "สร้างรายการชำระรอบแรก" : "สร้างรายการชำระแพ็กเกจ"}
          description="ขั้นตอนนี้ยังไม่ออกใบเสร็จ ระบบจะสร้างรายการรอตรวจสอบก่อน และใบเสร็จจะออกอัตโนมัติหลัง IT ยืนยันเงินเข้าจริง"
          onClose={() => setActivePanel(null)}>
          <div className="mx-auto max-w-2xl space-y-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-950">
              <strong>ลำดับการทำงาน:</strong> สร้างรายการ → ร้านแจ้งชำระ/แนบสลิป → IT ตรวจรายการธนาคาร →
              อนุมัติ → ระบบเปิด/ต่อแพ็กเกจ + สร้างรอบบิล + ออกใบเสร็จอัตโนมัติ
            </div>
            {isInternalDemo ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              บัญชีทดสอบภายในไม่สร้างรายการรับชำระแพ็กเกจ
            </p> : null}
            {openRequests.length > 0 ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              มีรายการรอตรวจสอบอยู่แล้ว กรุณาปิดรายการเดิมก่อนสร้างรายการใหม่
            </p> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-bold text-slate-700">
                แพ็กเกจ
                <select value={firstPackageId} onChange={(event) => {
                  const packageId = event.target.value;
                  setFirstPackageId(packageId);
                  const prices = history.custom_payment_prices;
                  if (prices?.package_id === packageId) {
                    if (prices.monthly_price > 0 && prices.yearly_price <= 0) setFirstBillingInterval("monthly");
                    if (prices.yearly_price > 0 && prices.monthly_price <= 0) setFirstBillingInterval("yearly");
                  }
                }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal">
                  {history.packages.map((pkg) => <option key={pkg.id} value={pkg.id}>{pkg.name} · {pkg.code}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-bold text-slate-700">
                รอบชำระ
                <select value={firstBillingInterval}
                  onChange={(event) => setFirstBillingInterval(event.target.value === "yearly" ? "yearly" : "monthly")}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-normal">
                  <option value="monthly" disabled={firstIsCustom && firstMonthlyPrice <= 0}>รายเดือน</option>
                  <option value="yearly" disabled={firstYearlyPrice <= 0}>
                    รายปี{firstYearlyPrice <= 0 ? " · ยังไม่กำหนดราคา" : ""}
                  </option>
                </select>
              </label>
            </div>
            {firstIsCustom && history.contract?.package_id === firstPackage?.id && history.current_due?.due_at ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                <strong>กำหนดชำระตามสัญญาปัจจุบัน:</strong> {formatDate(history.current_due.due_at)}
                <p className="mt-1">รอบถัดไป {formatDate(history.current_due.next_period_start)} – {formatDate(history.current_due.next_period_end)} · สร้างรายการล่วงหน้าได้ โดยยังไม่ถือว่าชำระเงิน</p>
              </div>
            ) : null}
            {firstIsCustom && !firstCustomPrices ? <p className="text-sm text-amber-700">กรุณาบันทึกและอนุมัติรายละเอียด CUSTOM ของร้านก่อนสร้างรายการชำระ</p> : null}
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <div><p className="text-xs text-slate-500">แพ็กเกจที่เลือก</p>
                <strong className="mt-1 block text-lg text-slate-900">{firstPackage?.name || "—"}</strong></div>
              <div><p className="text-xs text-slate-500">ยอดที่ต้องตรวจรับ</p>
                <strong className="mt-1 block text-lg text-blue-700">{firstExpectedAmount > 0 ? formatMoney(firstExpectedAmount) : "ยังไม่มีราคา"}</strong></div>
            </div>
            <label className="grid gap-1 text-sm font-bold text-slate-700">
              หมายเหตุภายใน IT
              <textarea rows={3} maxLength={500} value={firstPaymentNote}
                onChange={(event) => setFirstPaymentNote(event.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2.5 font-normal"
                placeholder="เช่น สร้างรายการชำระรอบแรกหลังตั้งค่าร้านแล้ว" />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setActivePanel(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700">ยกเลิก</button>
              <button type="button" disabled={!canCreatePaymentRequest || creatingFirstPayment}
                onClick={() => void createFirstPaymentRequest()}
                className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-45">
                {creatingFirstPayment ? "กำลังสร้าง..." :
                  history.summary.receipt_count === 0 ? "สร้างรายการชำระรอบแรก" : "สร้างรายการชำระ"}
              </button>
            </div>
          </div>
        </WorkspaceModal> : null}

        {activePanel === "pending" ? <WorkspaceModal title="ตรวจสอบรายการรออนุมัติ"
          description="แยกคำขอ CUSTOM ที่รออนุมัติราคาออกจากการแจ้งชำระจริง สลิปที่ตรวจสอบผ่านจะเปิด POS ระหว่างรอ IT ตรวจเงินเข้าจริง และล็อกเฉพาะเมื่อ IT ไม่อนุมัติ"
          onClose={() => setActivePanel(null)}><section className="rounded-2xl border border-amber-200 bg-white p-3 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-black text-slate-900">ตรวจสอบรายการรออนุมัติ</h2>
              <p className="mt-1 text-sm text-slate-500">สลิปจากร้านเป็นเพียงหลักฐานประกอบ ต้องตรวจยอดเงินจริงในบัญชีบริษัทก่อนออกใบเสร็จ</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">{openRequests.length} รายการเปิดอยู่</span>
              <button type="button" onClick={() => void reload().catch((cause) => setError(cause instanceof Error ? cause.message : "รีเฟรชรายการไม่สำเร็จ"))}
                disabled={Boolean(busyId)} className="min-h-10 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-blue-700 disabled:opacity-40">
                รีเฟรชรายการหลังร้านส่งสลิป
              </button>
            </div>
          </div>

          {openRequests.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-5 text-sm text-slate-500">ไม่มีรายการรอตรวจสอบ</p> :
            <div className="mt-4 space-y-4">{openRequests.map((row) => {
              if(row.kind==="custom_quote_request")return <article key={row.id}
                data-testid="it-custom-quote-awaiting-terms"
                className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-base text-violet-950">{row.requested_package_name || "CUSTOM"}</strong>
                  <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-bold text-violet-800">คำขอกำหนดราคา CUSTOM</span>
                  <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-slate-700">{REQUEST_STATUS[row.status] || row.status}</span>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-700">
                  รายการนี้ยังเป็นคำขอตกลงแพ็กเกจ ไม่ใช่รายการโอนเงิน ไม่มีสลิปให้สแกน และไม่ควรอนุมัติหรือปฏิเสธในฐานะการชำระเงิน
                </p>
                <div className="mt-3 rounded-xl border border-violet-200 bg-white p-3 text-sm">
                  <p className="font-bold text-slate-800">ขั้นต่อไปสำหรับ IT</p>
                  <p className="mt-1 text-slate-600">ไปที่ Tenants / Stores → เลือกร้านนี้ → CUSTOM PACKAGE → ตรวจราคา โควตา และรอบบิล → กด “อนุมัติและส่งยอดให้ POS” ก่อนให้ลูกค้าชำระผ่าน POS หรือ LINE</p>
                  <p className="mt-2 text-xs text-slate-500">รับคำขอเมื่อ {formatDateTime(row.submitted_at)} · ยอดเรียกเก็บยังไม่ได้ยืนยัน · Auto Scan ไม่เกี่ยวกับรายการนี้</p>
                  <Link href="/it-admin/tenants" className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-violet-700 px-4 py-2 text-sm font-bold text-white hover:bg-violet-800">
                    ไปจัดการ CUSTOM ใน Tenants / Stores
                  </Link>
                </div>
              </article>;
              const draft = draftFor(row);
              const diff = amountDifference(row);
              const canApprove = row.status === "under_review" && row.kind === "payment_notice";
              return <article key={row.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="grid gap-4 xl:grid-cols-[1.15fr_.85fr]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-base text-slate-900">{row.requested_package_name || "แพ็กเกจ"}</strong>
                      <span className="rounded-full bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700">{billingLabel(row.billing_interval)}</span>
                      <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800">{REQUEST_STATUS[row.status] || row.status}</span>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      <div className="rounded-lg bg-white p-3"><p className="text-xs text-slate-500">ยอดตามแพ็กเกจ</p><strong>{formatMoney(row.expected_amount,row.currency || "THB")}</strong></div>
                      <div className="rounded-lg bg-white p-3"><p className="text-xs text-slate-500">ยอดที่ร้านแจ้ง</p><strong>{formatMoney(row.amount_reported,row.currency || "THB")}</strong></div>
                      <div className="rounded-lg bg-white p-3"><p className="text-xs text-slate-500">ผลต่าง</p>
                        <strong className={diff === null ? "text-slate-500" : Math.abs(diff) < 0.005 ? "text-emerald-700" : "text-red-700"}>
                          {diff === null ? "—" : Math.abs(diff) < 0.005 ? "ยอดตรงกัน" : formatMoney(diff,row.currency || "THB")}
                        </strong>
                      </div>
                    </div>
                    <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      <div><dt className="text-xs text-slate-500">วันที่แจ้ง</dt><dd className="font-semibold">{formatDateTime(row.submitted_at)}</dd></div>
                      <div><dt className="text-xs text-slate-500">วันที่ร้านแจ้งว่าโอน</dt><dd className="font-semibold">{formatDateTime(row.transfer_at || null)}</dd></div>
                      <div><dt className="text-xs text-slate-500">ชื่อผู้โอน</dt><dd className="font-semibold">{row.payer_name || "—"}</dd></div>
                      <div><dt className="text-xs text-slate-500">อ้างอิงจากร้าน</dt><dd className="break-all font-semibold">{row.transfer_reference || "—"}</dd></div>
                      <div><dt className="text-xs text-slate-500">Auto Scan</dt><dd className="font-semibold">{row.auto_check_status === "passed" ? "ผ่าน · เปิดชั่วคราวแล้ว" : row.auto_check_status === "needs_review" ? "ต้องตรวจด้วยคน" : row.auto_check_status || "—"}</dd></div>
                      <div><dt className="text-xs text-slate-500">การยืนยันจาก IT</dt><dd className="font-semibold">{row.status==="under_review"?"รอยืนยันผลตรวจสอบ ไม่มีการล็อกตามเวลา":"ตรวจสอบตามสถานะคำขอ"}</dd></div>
                    </dl>
                    {row.note ? <p className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-600">หมายเหตุร้าน: {row.note}</p> : null}
                    {row.evidence_source === "it_forwarded_customer_chat" ? (
                      <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-5 text-blue-900">
                        <strong>ฝ่าย IT แนบสลิปจากแชทลูกค้า</strong>
                        {row.evidence_attached_at ? " · " + formatDateTime(row.evidence_attached_at) : ""}
                        {row.evidence_source_note ? " · " + row.evidence_source_note : ""}
                        <span className="mt-1 block">ยังไม่ใช่การยืนยันว่าได้รับเงินจากธนาคาร</span>
                      </p>
                    ) : null}

                    {!row.has_evidence && ["renewal_intent", "payment_notice"].includes(row.kind) ? (
                      <div className="mt-3 grid gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-3 sm:p-4">
                        <div>
                          <p className="text-sm font-black text-blue-950">แนบสลิปแทนลูกค้า (รับจากแชท)</p>
                          <p className="mt-1 text-xs leading-5 text-blue-900">
                            ใช้สำหรับกรณีลูกค้าส่งภาพผ่านแชท/LINE · แนบในคำขอเดิม ไม่สร้างยอดรับชำระซ้ำ
                          </p>
                        </div>
                        <label className="grid min-w-0 gap-1 text-xs font-bold text-slate-700">
                          เลือกรูปสลิป JPG, PNG, WebP (สูงสุด 4 MB)
                          <input type="file" accept="image/jpeg,image/png,image/webp"
                            disabled={Boolean(busyId)}
                            onChange={(event) => setChatSlipFiles((current) => ({
                              ...current, [row.id]: event.target.files?.[0] ?? null
                            }))}
                            className="block min-h-11 w-full min-w-0 rounded-lg border border-blue-200 bg-white p-2 text-sm font-normal file:mr-2 file:rounded-md file:border-0 file:bg-blue-100 file:p-2 file:font-bold file:text-blue-700 disabled:opacity-50"
                          />
                        </label>
                        <label className="grid gap-1 text-xs font-bold text-slate-700">
                          แหล่งที่มา / หมายเหตุแชท (ถ้ามี)
                          <input maxLength={500} value={chatSlipNotes[row.id] || ""}
                            disabled={Boolean(busyId)} placeholder="เช่น ลูกค้าส่งผ่าน LINE OA วันที่ ..."
                            onChange={(event) => setChatSlipNotes((current) => ({
                              ...current, [row.id]: event.target.value
                            }))}
                            className="min-h-11 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-normal disabled:opacity-50"
                          />
                        </label>
                        <button type="button" disabled={Boolean(busyId) || !chatSlipFiles[row.id]}
                          onClick={() => void uploadChatSlip(row)}
                          className="min-h-12 rounded-lg bg-blue-700 px-4 py-3 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-50">
                          {busyId === row.id ? "กำลังแนบหลักฐาน..." : "อัปโหลดสลิปเข้าคำขอเดิม"}
                        </button>
                        <p className="text-xs leading-5 text-blue-900">
                          การแนบสลิปไม่ใช่การรับเงิน ต้องตรวจยอดเข้าบัญชีธนาคารของบริษัทจริงก่อนกดอนุมัติ
                        </p>
                      </div>
                    ) : null}
                    {chatSlipFeedback?.id === row.id ? (
                      <p role={chatSlipFeedback.success ? "status" : "alert"}
                        className={"mt-3 rounded-lg border p-3 text-sm font-semibold " +
                          (chatSlipFeedback.success
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-red-200 bg-red-50 text-red-800")}>
                        {chatSlipFeedback.message}
                      </p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {row.slip_url ? <a href={row.slip_url} target="_blank" rel="noopener noreferrer"
                        className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-bold text-blue-700">
                        เปิดสลิปการชำระเงิน
                      </a> : <span className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-500">
                        {row.has_evidence ? "มีสลิป แต่สร้างลิงก์ชั่วคราวไม่สำเร็จ" : "ยังไม่มีสลิป"}
                      </span>}
                      <button type="button" disabled={Boolean(busyId)}
                        onClick={()=>void editRequestRecord(row)}
                        className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-700 disabled:opacity-40">
                        แก้ไขรายการ
                      </button>
                      {canDelete ? <button type="button" disabled={Boolean(busyId)}
                        onClick={()=>void deleteRequestRecord(row)}
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-700 disabled:opacity-40">
                        ลบรายการ
                      </button> : null}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <label className="grid gap-1 text-xs font-bold text-slate-700">
                      หมายเหตุ IT / เหตุผลไม่อนุมัติ
                      <textarea rows={2} maxLength={500} value={notes[row.id] || ""}
                        onChange={(event) => setNotes((current) => ({ ...current, [row.id]: event.target.value }))}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                        placeholder="ระบุข้อมูลตรวจสอบ หรือเหตุผลเมื่อไม่อนุมัติ" />
                    </label>

                    {row.status === "pending" ? <div className="mt-3 grid gap-2">
                      <button type="button" disabled={Boolean(busyId)}
                        onClick={() => void review(row.id,"under_review")}
                        className="rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50">
                        รับเรื่องและเริ่มตรวจสอบ
                      </button>
                      <button type="button" disabled={Boolean(busyId)}
                        onClick={() => void review(row.id,"reject")}
                        className="rounded-lg border border-red-200 bg-white px-3 py-2.5 text-sm font-bold text-red-700 disabled:opacity-50">
                        ไม่อนุมัติ
                      </button>
                    </div> : null}

                    {row.status === "under_review" ? <>
                      {row.kind !== "payment_notice" ?
                        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                          <strong className="block text-sm">ยังอนุมัติรับเงินไม่ได้ — รอแนบสลิปในคำขอเดิม</strong>
                          <span className="mt-1 block">รายการนี้เป็นเพียงคำขอต่ออายุ สามารถใช้ปุ่ม “อัปโหลดสลิปเข้าคำขอเดิม” ทางซ้าย เมื่อได้รับสลิปจากแชท หรือให้เจ้าของร้านแนบสลิปผ่าน POS จากนั้นตรวจยอดเข้าธนาคารบริษัทจริง</span>
                        </p> :
                        <div className="mt-3 grid gap-2">
                          {!row.has_evidence ? <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                            รายการนี้ไม่มีไฟล์สลิปในระบบ ให้ยึดการตรวจรายการธนาคารของบริษัทเป็นหลักก่อนอนุมัติ
                          </p> : null}
                          <label className="grid gap-1 text-xs font-bold text-slate-700">เลขอ้างอิงธุรกรรมธนาคาร
                            <input maxLength={160} value={draft.bank_transaction_reference}
                              onChange={(event) => patchDraft(row,{bank_transaction_reference:event.target.value})}
                              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                              placeholder="Bank Transaction Ref." />
                          </label>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <fieldset className="grid gap-1.5 text-xs font-bold text-slate-700">
                              <legend>วันและเวลาเงินเข้าจริง (เวลาประเทศไทย)</legend>
                              <div className="grid grid-cols-[minmax(0,1fr)_minmax(100px,.6fr)] gap-2">
                                <label className="min-w-0">
                                  <span className="mb-1 block text-xs text-slate-600">วันที่</span>
                                  <input type="date" aria-label="วันที่เงินเข้าจริง" lang="en"
                                    value={draft.bank_received_date}
                                    onChange={(event)=>patchDraft(row,{bank_received_date:event.target.value})}
                                    className="w-full min-w-0 rounded-lg border border-slate-300 px-2 py-2 text-sm font-normal"/>
                                </label>
                                <label className="min-w-0">
                                  <span className="mb-1 block text-xs text-slate-600">เวลา (24 ชั่วโมง)</span>
                                  <input type="time" aria-label="เวลาเงินเข้าจริง"
                                    value={draft.bank_received_time}
                                    onChange={(event)=>patchDraft(row,{bank_received_time:event.target.value})}
                                    className="w-full min-w-0 rounded-lg border border-slate-300 px-2 py-2 text-sm font-normal"/>
                                </label>
                              </div>
                              <span className="font-normal leading-5 text-slate-600">ต้องเลือกวันที่และเวลาให้ครบตามรายการเดินบัญชี ไม่ใช้เวลาที่ลูกค้าแจ้งแทน</span>
                            </fieldset>
                            <label className="grid gap-1 text-xs font-bold text-slate-700">ยอดเงินจริงที่เข้าบัญชี
                              <input type="number" min="0.01" step="0.01" value={draft.amount_received}
                                onChange={(event) => patchDraft(row,{amount_received:event.target.value})}
                                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
                            </label>
                          </div>
                          <label className="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
                            <input type="checkbox" checked={draft.confirmed_bank_receipt}
                              onChange={(event) => patchDraft(row,{confirmed_bank_receipt:event.target.checked})}
                              className="mt-0.5 h-4 w-4" />
                            <span>ตรวจสอบแล้วว่าเงินเข้าบัญชีบริษัทจริง ยอดและเลขอ้างอิงตรงกับรายการธนาคาร</span>
                          </label>
                        </div>}

                      <div className="mt-3 grid gap-2">
                        {settlementErrors[row.id] ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">{settlementErrors[row.id]}</p> : null}
                        {canApprove ? <button type="button"
                          disabled={Boolean(busyId) || !draft.confirmed_bank_receipt}
                          onClick={() => void settle(row)}
                          className="min-h-12 rounded-lg bg-emerald-600 px-3 py-2.5 text-sm font-black text-white disabled:opacity-50">
                          {busyId === row.id ? "กำลังอนุมัติ..." : "อนุมัติ + ต่อแพ็กเกจ + ออกใบเสร็จ"}
                        </button> : <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-center text-sm font-bold text-amber-900">
                          รอสลิปจาก POS หรือฝ่าย IT ก่อนอนุมัติ
                        </div>}
                        <button type="button" disabled={Boolean(busyId)}
                          onClick={() => void review(row.id,"reject")}
                          className="rounded-lg border border-red-200 bg-white px-3 py-2.5 text-sm font-bold text-red-700 disabled:opacity-50">
                          ไม่อนุมัติ
                        </button>
                      </div>
                    </> : null}
                  </div>
                </div>
              </article>;
            })}</div>}
        </section></WorkspaceModal> : null}

        {activePanel === "payments" ? <WorkspaceModal title="ตารางการชำระและต่อแพ็กเกจแต่ละครั้ง"
          description="รายการรับเงินจริงและใบเสร็จที่เชื่อมกับฝั่ง CpIPOS เมนูชำระเงิน"
          onClose={() => setActivePanel(null)}><section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-black text-slate-900">ตารางการชำระและต่อแพ็กเกจแต่ละครั้ง</h2>
          <p className="mt-1 text-sm text-slate-500">ข้อมูลรับเงินจริงและใบเสร็จเป็นแหล่งคำนวณยอด รายการเดียวกันจะแสดงในฝั่ง CpIPOS เมนูชำระเงินด้วย · ใบเสร็จที่ออกจริงจะไม่ Hard Delete แต่ใช้ยกเลิกเอกสารและเก็บ Audit ไว้</p>
          {history.receipts.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-5 text-sm text-slate-500">ยังไม่มีใบเสร็จจากรายการรับเงินจริง</p> :
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead><tr className="border-b bg-slate-50 text-slate-500">
                  {["วันที่รับชำระ","เลขที่ใบเสร็จ","แพ็กเกจ","รอบ","ช่วงบริการ","ยอดรับจริง","เอกสาร","จัดการ"].map((label) =>
                    <th className="p-3" key={label}>{label}</th>)}
                </tr></thead>
                <tbody>{history.receipts.map((row) => <tr className="border-b" key={row.id}>
                  <td className="p-3">{formatDateTime(row.issued_at)}</td>
                  <td className="p-3 font-bold text-blue-700">{row.receipt_number}</td>
                  <td className="p-3">{row.package_name || "แพ็กเกจ"}<br/><span className="text-xs text-slate-500">{row.package_code || "—"}</span></td>
                  <td className="p-3"><span className={row.billing_interval === "yearly"
                    ? "rounded-full bg-violet-50 px-2 py-1 font-semibold text-violet-700"
                    : "rounded-full bg-blue-50 px-2 py-1 font-semibold text-blue-700"}>{billingLabel(row.billing_interval)}</span></td>
                  <td className="p-3">{formatDate(row.period_start || null)} → {formatDate(row.period_end || null)}</td>
                  <td className="p-3 font-bold">{formatMoney(row.amount,row.currency)}</td>
                  <td className="p-3">
                    <a href={"/api/it-admin/v1/subscription-payments/receipts/" + encodeURIComponent(row.id)}
                      target="_blank" rel="noopener noreferrer"
                      className="inline-flex rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700">
                      เปิดใบเสร็จ / พิมพ์ PDF
                    </a>
                    {row.voided ? <p className="mt-1 text-xs font-bold text-red-600">ยกเลิกเอกสารแล้ว</p> : null}
                    {row.correction_note ? <p className="mt-1 max-w-[220px] text-xs text-slate-500">{row.correction_note}</p> : null}
                  </td>
                  <td className="p-3"><div className="flex flex-wrap gap-1">
                    <button type="button" disabled={busyId===row.id || row.voided} onClick={()=>void sendPaymentEmail(row)}
                      className="rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700 disabled:opacity-40">ส่งอีเมลยืนยันชำระ</button>
                    <button type="button" disabled={busyId===row.id} onClick={()=>void editReceiptRecord(row)}
                      className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700">แก้ไขหมายเหตุ</button>
                    {canDelete ? <button type="button" disabled={busyId===row.id || row.voided} onClick={()=>void voidReceiptRecord(row)}
                      className="rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-bold text-red-700 disabled:opacity-40">ลบ / ยกเลิกเอกสาร</button> : null}
                  </div></td>
                </tr>)}</tbody>
              </table>
            </div>}
        </section></WorkspaceModal> : null}

        {activePanel === "cycles" ? <WorkspaceModal title="รอบบิลแพ็กเกจ"
          description="ตรวจสอบช่วงบริการ ยอดเรียกเก็บ และยอดชำระของแต่ละรอบ"
          onClose={() => setActivePanel(null)}><section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-black text-slate-900">รอบบิลแพ็กเกจ</h2>
          {history.current_due ? <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-xs font-bold tracking-wide text-blue-700">CURRENT / NEXT DUE</p>
                <strong className="mt-1 block text-lg text-slate-900">{history.current_due.package_name || "แพ็กเกจปัจจุบัน"} · {dueStatusLabel(history.current_due.status)}</strong>
                <p className="mt-1 text-sm text-slate-600">ครบกำหนด {formatDate(history.current_due.due_at)} · รอบถัดไป {formatDate(history.current_due.next_period_start)} → {formatDate(history.current_due.next_period_end)}</p>
              </div>
              <div className="text-right"><strong className="block text-xl text-blue-800">{formatMoney(history.current_due.amount_due,history.current_due.currency)}</strong>
                <span className="text-xs text-slate-500">ยอดชำระรอบนี้ {formatMoney(history.current_due.amount_paid,history.current_due.currency)}</span></div>
            </div>
            <p className="mt-3 text-xs text-slate-500">สถานะนี้คำนวณจากวันสิ้นสุดสิทธิ์/สัญญาปัจจุบัน ไม่ใช้รายการ Settlement เก่ามาแทนรอบที่กำลังจะถึง</p>
          </div> : null}
          <h3 className="mt-5 font-bold text-slate-800">ประวัติรอบบิลจาก Settlement</h3>
          {history.cycles.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-5 text-sm text-slate-500">ยังไม่มีรอบบิลที่บันทึกไว้</p> :
            <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[820px] text-left text-sm">
              <thead><tr className="border-b text-slate-500">{["แพ็กเกจ","เริ่มรอบ","สิ้นสุดรอบ","ยอดเรียกเก็บ","ยอดชำระ","สถานะ","จัดการ"]
                .map((label) => <th className="p-3" key={label}>{label}</th>)}</tr></thead>
              <tbody>{history.cycles.map((row) => <tr className="border-b" key={row.id}>
                <td className="p-3">{row.package_name || "—"}</td>
                <td className="p-3">{formatDate(row.period_start)}</td>
                <td className="p-3">{formatDate(row.period_end)}</td>
                <td className="p-3">{formatMoney(row.amount_due)}</td>
                <td className="p-3">{formatMoney(row.amount_paid)}</td>
                <td className="p-3">{row.status === "paid" ? "ชำระแล้ว (ประวัติ)" : dueStatusLabel(row.status)}</td>
                <td className="p-3"><div className="flex gap-1">
                  <button type="button" disabled={busyId===row.id || row.status==="paid" || Number(row.amount_paid)>0}
                    onClick={()=>void editCycleRecord(row)}
                    className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700 disabled:opacity-35">แก้ไข</button>
                  {canDelete ? <button type="button" disabled={busyId===row.id || row.status==="paid" || Number(row.amount_paid)>0}
                    onClick={()=>void deleteCycleRecord(row)}
                    className="rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-bold text-red-700 disabled:opacity-35">ลบ</button> : null}
                </div></td>
              </tr>)}</tbody>
            </table></div>}
        </section></WorkspaceModal> : null}

        {activePanel === "history" ? <WorkspaceModal title="ประวัติคำขอและผลตรวจสอบ"
          description="ดูคำขอทั้งหมด ผลตรวจสอบ หมายเหตุ และใบเสร็จที่เชื่อมกัน"
          onClose={() => setActivePanel(null)}><section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-black text-slate-900">ประวัติคำขอและผลตรวจสอบ</h2>
          {completedRequests.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-5 text-sm text-slate-500">ยังไม่มีคำขอที่ปิดรายการ</p> :
            <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm">
              <thead><tr className="border-b text-slate-500">{["วันที่","แพ็กเกจ / รอบ","ประเภท","ยอดแจ้ง","ผลตรวจสอบ","ใบเสร็จ","จัดการ"]
                .map((label) => <th className="p-3" key={label}>{label}</th>)}</tr></thead>
              <tbody>{completedRequests.map((row) => {
                const receipt = receiptByRequest.get(row.id);
                return <tr className="border-b" key={row.id}>
                  <td className="p-3">{formatDateTime(row.submitted_at)}</td>
                  <td className="p-3">{row.requested_package_name || "—"} · {billingLabel(row.billing_interval)}</td>
                  <td className="p-3">{row.kind === "payment_notice" ? "แจ้งชำระเงิน"
                        : row.kind === "custom_quote_request" ? "คำขอราคา CUSTOM"
                        : row.kind === "ai_addon_payment" ? "AI Add-on" : "ขอต่ออายุ"}</td>
                  <td className="p-3">{formatMoney(row.amount_reported,row.currency || "THB")}</td>
                  <td className="p-3"><strong>{REQUEST_STATUS[row.status] || row.status}</strong>{row.review_note ? <p className="mt-1 text-xs text-slate-500">{row.review_note}</p> : null}</td>
                  <td className="p-3">{receipt ? <a
                    href={"/api/it-admin/v1/subscription-payments/receipts/" + encodeURIComponent(receipt.id)}
                    target="_blank" rel="noopener noreferrer"
                    className="font-bold text-blue-700 underline">{receipt.receipt_number}</a> : "—"}</td>
                  <td className="p-3"><div className="flex flex-wrap gap-1">
                     {row.status==="rejected" ? <button type="button" disabled={busyId===row.id}
                       onClick={()=>void review(row.id,"under_review",true).then(()=>setActivePanel("pending"))}
                       className="rounded-md bg-blue-700 px-2 py-1 text-xs font-bold text-white disabled:opacity-35">
                       เปิดตรวจสอบใหม่
                     </button> : null}
                    <button type="button" disabled={busyId===row.id || row.status==="approved"}
                      onClick={()=>void editRequestRecord(row)}
                      className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700 disabled:opacity-35">แก้ไข</button>
                    {canDelete ? <button type="button" disabled={busyId===row.id || row.status==="approved"}
                      onClick={()=>void deleteRequestRecord(row)}
                      className="rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-bold text-red-700 disabled:opacity-35">ลบ</button> : null}
                  </div></td>
                </tr>;
              })}</tbody>
            </table></div>}
        </section></WorkspaceModal> : null}

        {activePanel === "audit" ? <WorkspaceModal title="Audit การอนุมัติ / ไม่อนุมัติ"
          description="ประวัติสถานะการอนุมัติและการไม่อนุมัติสำหรับตรวจสอบย้อนหลัง"
          onClose={() => setActivePanel(null)}><section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-black text-slate-900">Audit การอนุมัติ / ไม่อนุมัติ</h2>
          <p className="mt-1 text-xs text-slate-500">Audit เป็นหลักฐานระบบ จึงไม่อนุญาตให้แก้ไขหรือลบจากหน้าจอนี้</p>
          {history.approval_events.length === 0 ? <p className="mt-3 text-sm text-slate-500">ยังไม่มีเหตุการณ์อนุมัติแพ็กเกจ</p>
            : <ul className="mt-3 grid gap-2 md:grid-cols-2">{history.approval_events.map((item) => <li key={item.id}
              className="rounded-lg border border-slate-100 p-3 text-sm">
              <strong>{formatDateTime(item.created_at)}</strong><br/>
              {item.action} · {item.from_status || "—"} → {item.to_status || "—"}
            </li>)}</ul>}
        </section></WorkspaceModal> : null}

        {activePanel === "summary" ? <WorkspaceModal title="สรุปยอดชำระ"
          description="คำนวณจากใบเสร็จที่ออกจริง แยกรายเดือน รายปี และยอดรวม"
          onClose={() => setActivePanel(null)}><section className="grid gap-3 md:grid-cols-3">
          <article className="rounded-2xl border border-blue-200 bg-blue-50 p-5">
            <p className="text-sm font-semibold text-blue-700">ยอดชำระแบบรายเดือน</p>
            <strong className="mt-2 block text-2xl text-blue-950">{formatMoney(history.summary.monthly_paid)}</strong>
            <p className="mt-1 text-xs text-blue-700">{history.summary.monthly_count} ครั้ง</p>
          </article>
          <article className="rounded-2xl border border-violet-200 bg-violet-50 p-5">
            <p className="text-sm font-semibold text-violet-700">ยอดชำระแบบรายปี</p>
            <strong className="mt-2 block text-2xl text-violet-950">{formatMoney(history.summary.yearly_paid)}</strong>
            <p className="mt-1 text-xs text-violet-700">{history.summary.yearly_count} ครั้ง</p>
          </article>
          <article className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
            <p className="text-sm font-semibold text-emerald-700">ยอดรับชำระรวมทั้งหมด</p>
            <strong className="mt-2 block text-2xl text-emerald-950">{formatMoney(history.summary.total_paid)}</strong>
            <p className="mt-1 text-xs text-emerald-700">คำนวณจากใบเสร็จที่ออกจริง {history.summary.receipt_count} ใบ</p>
          </article>
        </section></WorkspaceModal> : null}
      </> : null}
    </section>
  );
}
