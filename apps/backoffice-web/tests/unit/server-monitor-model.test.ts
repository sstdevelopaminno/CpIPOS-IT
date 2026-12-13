import { describe, expect, it } from "vitest";
import { capacityLevel, parseProviderSummary, PROVIDERS, providerLevel } from "../../src/lib/server-monitor-model";
describe("server monitor", () => {
  it("uses explicit thresholds and never calls missing data healthy", () => {
    expect([null, NaN, -1, 0, 59.99, 60, 75, 90, 100].map(capacityLevel)).toEqual(["unknown","unknown","unknown","normal","normal","watch","warning","critical","critical"]);
  });
  it("maps official status indicators conservatively", () => {
    expect(["none","minor","maintenance","major","critical","invalid"].map(providerLevel)).toEqual(["normal","watch","watch","warning","critical","unknown"]);
  });
  it("preserves known notices from partial incident.io compatibility feeds without false green",()=>{
    const result=parseProviderSummary(PROVIDERS[0],{status:{indicator:"none"},scheduled_maintenances:[{id:"a",name:"Pooler maintenance",status:"scheduled",incident_updates:[{body:"Time is described in provider notice"}]}]},"2026-12-08T08:00Z");
    expect(result.level).toBe("unknown");
    expect(result.notices).toHaveLength(1);
    expect(result.notices[0]).toMatchObject({startsAt:null,endsAt:null,kind:"maintenance"});
    expect(parseProviderSummary(PROVIDERS[0],{status:{indicator:"critical"}},"now").level).toBe("critical");
  });
  it("accepts the verified Supabase compatibility status without claiming complete incident data", () => {
    const raw = {page:{name:"Supabase",url:"https://status.supabase.com/"},status:{indicator:"none",description:"All Systems Operational"},components:[{name:"Auth",status:"operational"}],scheduled_maintenances:[{id:"m",name:"Maintenance",status:"scheduled"}]};
    const result = parseProviderSummary(PROVIDERS[0],raw,"2026-12-13T03:57:00Z");
    expect(result).toMatchObject({level:"normal",noticesComplete:false});
    expect(result.notices).toHaveLength(1);
    expect(parseProviderSummary(PROVIDERS[1],raw,"now").level).toBe("unknown");
    expect(parseProviderSummary(PROVIDERS[0],{...raw,incidents:null},"now").level).toBe("unknown");
    expect(parseProviderSummary(PROVIDERS[0],{...raw,components:[]},"now").level).toBe("unknown");
  });
  it("preserves maintenance windows and filters resolved incidents", () => {
    const payload = parseProviderSummary(PROVIDERS[0], { status: { indicator: "none", description: "OK" }, incidents: [{ id:"old",name:"Resolved",status:"resolved" }], scheduled_maintenances: [{ id:"m1",name:"Pooler maintenance",status:"scheduled",impact:"maintenance",scheduled_for:"2026-12-16T14:00:00Z",scheduled_until:"2026-12-16T16:00:00Z",incident_updates:[{body:"provider notice"}] }] }, "2026-12-08T08:00:00Z");
    expect(payload.notices).toHaveLength(1);
    expect(payload.notices[0]).toMatchObject({kind:"maintenance",startsAt:"2026-12-16T14:00:00Z",endsAt:"2026-12-16T16:00:00Z",detail:"provider notice"});
    expect(parseProviderSummary(PROVIDERS[0],{status:{indicator:"none"}},"now").level).toBe("unknown");
  });
});
