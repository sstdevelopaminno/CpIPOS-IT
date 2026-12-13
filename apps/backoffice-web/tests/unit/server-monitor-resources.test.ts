import { describe, expect, it } from "vitest";
import { parseResourceReading, capacityRisk } from "../../src/lib/server-monitor-model";
describe("monitor resource payload",()=>{
it("never turns missing storage into zero",()=>{
 const r=parseResourceReading({cluster_bytes:100,storage_bytes:null,cluster_connections:23,max_connections:60,history:[{at:"2026-12-07T00:00:00Z",bytes:90},{at:"invalid",bytes:10},{at:"2026-12-08T00:00:00Z",bytes:100}]});
 expect(r?.storage_bytes).toBeNull();
 expect(r?.history).toHaveLength(2);
 expect(parseResourceReading(null)).toBeNull();
 expect(capacityRisk(10,true)).toBe("critical");
});
});