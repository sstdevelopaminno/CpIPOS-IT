import { createRequire } from "node:module";
import { mkdtemp,rm,readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join,resolve } from "node:path";
import assert from "node:assert/strict";
const requireTool=createRequire(join(process.env.MONITOR_UAT_TOOLS,"package.json"));
const {build}=requireTool("esbuild"),{chromium}=requireTool("playwright");
const dir=await mkdtemp(join(tmpdir(),"cpi-receipt-safety-"));
let browser;
try{
 const app=resolve("apps/backoffice-web");
 await build({stdin:{contents:'import {buildSafeReceipt,receiptTextLines} from "./src/components/printing/receipt-safe-dom"; window.receiptFixture={buildSafeReceipt,receiptTextLines};',resolveDir:app,loader:"ts"},bundle:true,platform:"browser",outfile:join(dir,"bundle.js")});
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage();
 const fixtureUrl = "https://receipt-fixture.test/";
 await page.route("**/*", route => route.request().url() === fixtureUrl
  ? route.fulfill({ contentType: "text/html", body: "<!doctype html><body><div id='root'></div></body>" })
  : route.abort());
 await page.goto(fixtureUrl);
 await page.addScriptTag({content:await readFile(join(dir,"bundle.js"),"utf8")});
 const observed=await page.evaluate(()=>{
  const html='<style>.line {color:black;width:80mm;background-image:url(https://invalid.example/x)} @import "https://invalid.example/y";</style><main><p class="line" onclick="window.pwned=1">สินค้า &amp; VAT</p><table><tr><td>100</td><td>บาท</td></tr></table><img src="https://invalid.example/x" onerror="window.pwned=1"><svg onload="window.pwned=1"></svg><iframe srcdoc="<script>window.pwned=1</script>"></iframe><script>window.pwned=1</script><div style="color:red;background-image:url(https://invalid.example/z)">รวม</div></main>';
  const {fragment,styles}=window.receiptFixture.buildSafeReceipt(html);
  const root=document.getElementById("root");root.append(fragment);
  return {text:root.textContent,unsafe:root.querySelectorAll("script,iframe,svg,img,[onclick],[onerror]").length,styles,inline:root.querySelector("main div").style.cssText,pwned:window.pwned??0,lines:window.receiptFixture.receiptTextLines(html)};
 });
 assert.equal(observed.unsafe,0);assert.equal(observed.pwned,0);
 assert.ok(observed.text.includes("สินค้า & VAT"));assert.ok(observed.lines.some(x=>x.includes("100")&&x.includes("บาท")));
 assert.ok(observed.styles.includes("color: black"));assert.ok(!observed.styles.includes("url("));assert.ok(!observed.inline.includes("url("));
 const logoSources = await page.evaluate(() => {
  const logo = "/brand/cpipos-logo.png";
  const html = '<img src="' + logo + '"><img src="' + location.origin + logo +
    '"><img src="https://other-receipt-fixture.test' + logo + '">';
  const { fragment } = window.receiptFixture.buildSafeReceipt(html);
  return Array.from(fragment.querySelectorAll("img"), image => image.getAttribute("src"));
 });
 assert.deepEqual(logoSources, ["/brand/cpipos-logo.png", "/brand/cpipos-logo.png"]);
 console.log("Receipt DOM security fixture PASS (no hardware or production)");
}finally{await browser?.close();await rm(dir,{recursive:true,force:true});}
