import { describe, expect, it } from "vitest";
import { parseResourceReading, capacityRisk, quotaComparison } from "../../src/lib/server-monitor-model";
describe("monitor resource payload",()=>{
it("never turns missing storage into zero",()=>{
 const r=parseResourceReading({cluster_bytes:100,storage_bytes:null,cluster_connections:23,max_connections:60,history:[{at:"2026-12-07T00:00:00Z",bytes:90},{at:"invalid",bytes:10},{at:"2026-12-08T00:00:00Z",bytes:100}]});
 expect(r?.storage_bytes).toBeNull();
 expect(r?.history).toHaveLength(2);
 expect(parseResourceReading(null)).toBeNull();
 expect(capacityRisk(10,true)).toBe("critical");
});
});
describe("limited-mode configured quota comparison",()=>{
 it("shows current database estimate without cluster data",()=>{
  const r=quotaComparison(90.32*1048576,500*1048576,null,null);
  expect(r?.percent).toBeCloseTo(18.064);
  expect(r?.remaining).toBeCloseTo(409.68*1048576);
  expect(r?.estimate).toBe(true);
  expect(capacityRisk(null,null)).toBe("unknown");
 });
 it("uses verified cluster comparison when present",()=>expect(quotaComparison(100,500,100,"free")).toEqual({percent:20,remaining:400,estimate:false}));
 it("does not invent paid quota or missing values",()=>{
  expect(quotaComparison(100,500,null,"pro")).toBeNull();
  expect(quotaComparison(0,500,null,null)).toBeNull();
  expect(quotaComparison(100,0,null,null)).toBeNull();
  expect(quotaComparison(NaN,500,null,null)).toBeNull();
 });
 it("clamps headroom at zero but preserves over-quota percent",()=>expect(quotaComparison(600,500,null,null)).toEqual({percent:120,remaining:0,estimate:true}));
});
