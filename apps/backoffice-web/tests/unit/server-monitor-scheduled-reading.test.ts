import { describe,expect,it } from "vitest";
import { parseScheduledReading, MONITOR_PROJECTS } from "../../src/lib/server-monitor-management";
const stamp="2026-12-08T08:00:00Z";
const reading={plan:"free",planCheckedAt:stamp,projects:MONITOR_PROJECTS.map(p=>({name:p.name,checkedAt:stamp,metrics:{memoryPercent:25,rootFilesystemPercent:20,ioInProgress:1},rates:{cpuNonIdlePercent:30,diskReadBytesPerSecond:100,diskWriteBytesPerSecond:200,sampleSeconds:60},samplingSource:"durable"}))};
describe("scheduler stored reading boundary",()=>{
 it("requires exactly the two unique project identities",()=>{
  expect(parseScheduledReading(reading)?.projects).toHaveLength(2);
  expect(parseScheduledReading({...reading,projects:[reading.projects[0],reading.projects[0]]})).toBeNull();
  expect(parseScheduledReading({...reading,projects:[reading.projects[0],{name:"foreign"}]})).toBeNull();
 });
 it("normalizes invalid numbers without returning raw fields",()=>{
  const value=parseScheduledReading({...reading,token:"fake-test-secret",projects:[{...reading.projects[0],metrics:{memoryPercent:101,rootFilesystemPercent:-1,ioInProgress:"1"}},reading.projects[1]]});
  expect(value?.projects[0].metrics).toEqual({memoryPercent:null,rootFilesystemPercent:null,ioInProgress:null});
  expect(value).not.toHaveProperty("token");
  expect(parseScheduledReading({...reading,planCheckedAt:"bad"})?.plan).toBeNull();
 });
});