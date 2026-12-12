import { afterEach, describe, expect, it, vi } from "vitest";
import { BROWSER_PRINT_AGENT_KEY, clearPrintAgentCredential, readPrintAgentCredential, setPrintAgentCredential } from "@/components/printing/browser-print-agent-credential";
afterEach(()=>{clearPrintAgentCredential();vi.unstubAllGlobals();});
describe("document-scoped print agent credential",()=>{
 it("purges legacy storage and never writes credential to either storage",()=>{
  const local={removeItem:vi.fn(),getItem:vi.fn(),setItem:vi.fn()};
  const session={removeItem:vi.fn(),getItem:vi.fn(),setItem:vi.fn()};
  vi.stubGlobal("window",{localStorage:local,sessionStorage:session});
  expect(readPrintAgentCredential()).toBe("");
  setPrintAgentCredential(" fixture-agent-key ");
  expect(readPrintAgentCredential()).toBe("fixture-agent-key");
  for(const store of [local,session]){
   expect(store.removeItem).toHaveBeenCalledWith(BROWSER_PRINT_AGENT_KEY);
   expect(store.setItem).not.toHaveBeenCalled();
   expect(store.getItem).not.toHaveBeenCalled();
  }
  clearPrintAgentCredential();
  expect(readPrintAgentCredential()).toBe("");
 });
 it("handles unavailable storage",()=>{
  vi.stubGlobal("window",{get localStorage(){throw Error("blocked")},get sessionStorage(){throw Error("blocked")}});
  setPrintAgentCredential("fixture");
  expect(readPrintAgentCredential()).toBe("fixture");
 });
});
