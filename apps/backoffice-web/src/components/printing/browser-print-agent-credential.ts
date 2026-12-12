"use client";

// Shared only within the current document. Never migrate a previously exposed
// persistent key into memory; operators must re-enter an authorized agent key.
export const BROWSER_PRINT_AGENT_KEY = "cpi_browser_print_agent_key_v1";
let currentKey = "";
export function clearLegacyPrintAgentCredential(): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.removeItem(BROWSER_PRINT_AGENT_KEY); } catch { /* storage unavailable */ }
  try { window.sessionStorage.removeItem(BROWSER_PRINT_AGENT_KEY); } catch { /* storage unavailable */ }
}
export function readPrintAgentCredential(): string {
  clearLegacyPrintAgentCredential();
  return currentKey;
}
export function setPrintAgentCredential(value: string): void {
  clearLegacyPrintAgentCredential();
  currentKey = value.trim();
}
export function clearPrintAgentCredential(): void {
  currentKey = "";
  clearLegacyPrintAgentCredential();
}
