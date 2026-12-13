// Isolated browser test of the real React component. No Supabase, Vercel, or production credentials.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const requireTool = createRequire(join(process.env.MONITOR_UAT_TOOLS, "package.json"));
const { build } = requireTool("esbuild");
const { chromium } = requireTool("playwright");
const app = resolve("apps/backoffice-web");
const output = await mkdtemp(join(tmpdir(), "cpi-monitor-uat-"));
let browser, server;
try {
  await build({
    stdin: { contents: 'import React from "react"; import {createRoot} from "react-dom/client"; import {ServerMonitorConsole} from "./src/components/it-admin/server-monitor-console"; createRoot(document.getElementById("root")).render(<ServerMonitorConsole language={new URLSearchParams(location.search).get("lang")==="en"?"en":"th"}/>);', resolveDir: app, loader: "tsx" },
    bundle: true, jsx: "automatic", platform: "browser", outfile: join(output, "bundle.js"), loader: { ".module.css": "local-css" },
    alias: { "@/lib/server-monitor-model": join(app,"src/lib/server-monitor-model.ts") },
    plugins: [{name:"fixture-link",setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:'import React from "react"; export default function Link({children,...props}){return React.createElement("a",props,children)}',loader:"js",resolveDir:app}));}}]
  });
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/bundle.css"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}#root{padding:8px}button,select,input{font:inherit}dialog:not([open]){display:none}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>';
  server = createServer(async(req,res)=>{
    try{
      const path = new URL(req.url,"http://localhost").pathname;
      if(path==="/"){res.setHeader("Content-Type","text/html");res.end(html);return;}
      if(path==="/bundle.js"||path==="/bundle.css"){res.setHeader("Content-Type",path.endsWith(".js")?"text/javascript":"text/css");res.end(await readFile(join(output,path.slice(1))));return;}
      res.writeHead(404).end();
    }catch{res.writeHead(500).end();}
  });
  await new Promise((yes,no)=>{server.once("error",no);server.listen(0,"127.0.0.1",yes);});
  const origin = "http://127.0.0.1:"+server.address().port;
  browser=await chromium.launch({headless:true});
  const now=Date.now(), stamp=new Date(now).toISOString(), mib=1048576;
  function source(bytes, stale=false, readOnly=false) {
    const checked=stale?new Date(now-600000).toISOString():stamp;
    return {enabled:true,ready:true,duration_ms:150,data:{database_bytes:bytes,quota_bytes:500*mib,remaining_bytes:500*mib-bytes,usage_percent:bytes/(500*mib)*100,connections_total:15,connections_active:2,checked_at:checked,top_tables:Array.from({length:8},(_,i)=>({schema:"public",table:"long_fixture_table_name_"+i,total_bytes:(8-i)*mib,estimated_rows:100})),resources:{cluster_bytes:bytes,max_connections:60,cluster_connections:23,read_only:readOnly,storage_bytes:29*mib,storage_objects:201,storage_checked_at:stamp,history:[{at:new Date(now-86400000).toISOString(),bytes:bytes-mib},{at:stamp,bytes}]}}};
  }
  const providers=["Supabase","Vercel","GitHub","Cloudflare"].map((name,i)=>({name,url:"https://example.invalid",checkedAt:stamp,level:i===0?"watch":"normal",description:"Fixture only",notices:i===0?Array.from({length:15},(_,j)=>({id:"n"+j,name:"Maintenance fixture "+j,status:"scheduled",impact:"maintenance",updatedAt:stamp,startsAt:stamp,endsAt:stamp,kind:"maintenance",detail:"Long maintenance fixture ".repeat(30)})):[]}));
  const registry={providers:providers.map(p=>({provider:p.name,checkedAt:stamp,level:p.level,complete:true})),openCount:1,notices:[{provider:"Supabase",kind:"incident",id:"incident1",title:"Durable incident fixture",state:"investigating",impact:"major",firstSeen:stamp,lastSeen:stamp,resolvedAt:null,detail:"Fixture",scheduledFor:null,scheduledUntil:null}]};
  for(const width of [360,390,768,1280,1440]){
    const page=await browser.newPage({viewport:{width,height:width<800?740:900},isMobile:width<500,hasTouch:width<500});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/api/it-admin/v1/dashboard",r=>r.fulfill({json:{data:{checked_at:stamp,quota:{plan:"free"},databases:{business:source(106*mib),operational:source(30*mib,true)}}}}));
    await page.route("**/api/it-admin/v1/server-monitor/providers",r=>r.fulfill({json:{data:providers}}));
    await page.route("**/api/it-admin/v1/server-monitor/alerts",r=>r.fulfill({json:{data:registry}}));
    await page.route("**/api/it-admin/v1/server-monitor/management",r=>r.fulfill({json:{data:{plan:"free",planCheckedAt:stamp,projects:[{name:"CpiPOS-001",checkedAt:stamp,metrics:{memoryPercent:42,rootFilesystemPercent:30,ioInProgress:2},rates:{cpuNonIdlePercent:25,diskReadBytesPerSecond:3145728,diskWriteBytesPerSecond:1572864,sampleSeconds:60}}]}}}));
    await page.goto(origin);
    await page.getByText("21.2%",{exact:true}).waitFor();
    await page.locator("article").filter({has:page.getByRole("heading",{name:"CpiPOS-Communications",exact:true})}).locator("[data-level=unknown]:visible").first().waitFor();
    await page.getByText("บำรุงรักษา: 15",{exact:false}).waitFor();
    assert.equal(await page.locator("dialog[open]").count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,"page horizontal overflow "+width);
    const details=page.getByRole("button",{name:"ดูรายละเอียด",exact:true}).first();
    await details.click();
    const dialog=page.locator("dialog[open]");
    await dialog.waitFor();
    await dialog.getByText("อันดับตารางที่ใช้พื้นที่สูงสุด").waitFor();
    await dialog.getByText("42.0%",{exact:true}).waitFor();
    await dialog.getByText("25.0%",{exact:true}).waitFor();
    await dialog.getByText("3.00",{exact:true}).waitFor();
    await dialog.getByRole("combobox").selectOption("7");
    assert.equal(await page.locator("dialog[open]").count(),1);
    const bounds=await dialog.boundingBox();
    assert.ok(bounds && bounds.x>=-1 && bounds.x+bounds.width<=width+1 && bounds.height<= (width<800?740:900)+1,"dialog overflow "+width);
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    assert.equal(await details.evaluate(el=>document.activeElement===el),true,"focus restoration");
    await page.getByRole("button",{name:"ดูประกาศทั้งหมด"}).click();
    await dialog.getByText("Maintenance fixture 14",{exact:false}).waitFor();
    assert.ok(await dialog.evaluate(el=>Array.from(el.querySelectorAll("div")).some(d=>getComputedStyle(d).overflowY==="auto"&&d.scrollHeight>d.clientHeight)),"long notice scroll");
    await dialog.getByRole("button",{name:"ปิด",exact:true}).click();
    await page.getByRole("button",{name:"เปิดศูนย์แจ้งเตือน"}).click();
    await dialog.getByText("Supabase · Durable incident fixture",{exact:true}).waitFor();
    await dialog.getByRole("combobox").selectOption("all");
    await dialog.getByRole("button",{name:"ปิด",exact:true}).click();
    await page.getByRole("button",{name:"คำนวณ / ดูรายละเอียด"}).click();
    await dialog.getByRole("combobox").selectOption({label:"3"});
    await dialog.getByRole("button",{name:"ปิด",exact:true}).click();
    await page.getByText("$45",{exact:true}).filter({visible:true}).waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
    console.log("PASS isolated fixture browser viewport "+width);
  }
  const page=await browser.newPage({viewport:{width:390,height:740}});
  await page.route("**/api/it-admin/v1/dashboard",r=>r.fulfill({json:{data:{checked_at:stamp,quota:{plan:"free"},databases:{business:source(106*mib,false,true),operational:source(30*mib)}}}}));
  await page.route("**/api/it-admin/v1/server-monitor/providers",r=>r.fulfill({status:503,body:"unavailable"}));
  await page.route("**/api/it-admin/v1/server-monitor/alerts",r=>r.fulfill({status:503,body:"unavailable"}));
  await page.route("**/api/it-admin/v1/server-monitor/management",r=>r.fulfill({status:503,body:"unavailable"}));
  await page.goto(origin+"?lang=en");
  await page.getByRole("button",{name:"Open alert center"}).click();
  await page.locator("dialog[open]").getByText("Registry unavailable; this does not mean there are no alerts.",{exact:true}).waitFor();
  await page.locator("dialog[open]").getByRole("button",{name:"Close",exact:true}).click();
  await page.locator("article").filter({has:page.getByRole("heading",{name:"CpiPOS-001",exact:true})}).locator("[data-level=critical]:visible").first().waitFor();
  await page.getByText("Latest status unavailable",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Status legend"}).click();
  await page.locator("dialog[open]").getByRole("button",{name:"Close",exact:true}).click();
  await page.close();
  console.log("PASS read-only critical, provider failure, English labels");
} finally {
  await browser?.close();
  if(server) await new Promise(yes=>server.close(yes));
  await rm(output,{recursive:true,force:true});
}
