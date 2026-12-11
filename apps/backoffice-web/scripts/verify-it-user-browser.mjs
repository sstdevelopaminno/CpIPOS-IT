import { createRequire } from "node:module";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const app = resolve("apps/backoffice-web");
const tools = createRequire(join(process.env.IT_UAT_TOOLS, "package.json"));
const local = createRequire(join(app, "package.json"));
const { build } = tools("esbuild");
const { chromium } = tools("playwright");
const postcss = local("postcss");
const tailwind = local("@tailwindcss/postcss");
const dir = await mkdtemp(join(tmpdir(), "it-user-fixture-"));
let browser;
try {
  const cssPath = join(app, "src/app/globals.css");
  const css = await postcss([tailwind({ base: app })]).process(await readFile(cssPath, "utf8"), { from: cssPath });
  await build({
    stdin: { contents: 'import React from "react"; import {createRoot} from "react-dom/client"; import {ItSystemUsersConsole} from "./src/components/it-admin/it-system-users-console"; createRoot(document.getElementById("root")).render(React.createElement(ItSystemUsersConsole));', resolveDir: app, loader: "tsx" },
    bundle: true, platform: "browser", jsx: "automatic", outfile: join(dir, "fixture.js"),
    define: { "process.env.NODE_ENV": '"production"' }
  });
  browser = await chromium.launch({ headless: true });
  for (const [width,height] of [[1366,768],[1024,600],[768,1024],[390,844],[360,480]]) {
    const page = await browser.newPage({ viewport: {width,height} });
    try {
      const writes = [];
      const origin = "https://it-user-fixture.test/";
      await page.route("**/*", async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (req.url() === origin) return route.fulfill({contentType:"text/html",body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'});
        if (url.origin === new URL(origin).origin && url.pathname === "/api/it-admin/v1/it-users") {
          if (req.method() === "GET") return route.fulfill({json:{data:{actor_role:"it_support",rows:[{id:"fixture",email:"fixture@example.invalid",full_name:"Fixture User",avatar_url:"",platform_role:"it_admin",is_active:true,created_at:null,updated_at:null}]}}});
          if (req.method() === "PATCH") { writes.push(req.postDataJSON()); return route.fulfill({json:{data:{password_changed:false,pin_changed:false}}}); }
        }
        return route.abort();
      });
      await page.goto(origin);
      await page.addStyleTag({content:css.css});
      await page.addScriptTag({content:await readFile(join(dir,"fixture.js"),"utf8")});
      await page.getByRole("button",{name:"แก้ไข",exact:true}).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      const save = dialog.getByRole("button",{name:"บันทึก",exact:true});
      const cancel = dialog.getByRole("button",{name:"ยกเลิก",exact:true});
      const checkBounds = async locator => {
        const box = await locator.boundingBox();
        assert.ok(box && box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1);
      };
      await checkBounds(dialog); await checkBounds(save); await checkBounds(cancel);
      assert.equal(await dialog.getByLabel("รหัสผ่านใหม่",{exact:true}).count(),0);
      assert.equal(await dialog.getByLabel("Security PIN",{exact:true}).count(),0);
      await dialog.getByRole("checkbox",{name:"เปลี่ยนรหัสผ่าน",exact:true}).check();
      const password = dialog.getByLabel("รหัสผ่านใหม่",{exact:true});
      assert.equal(await password.getAttribute("type"),"password");
      await password.fill("fixture-only-value");
      await dialog.getByRole("button",{name:"แสดงรหัส",exact:true}).click();
      assert.equal(await password.getAttribute("type"),"text");
      await dialog.getByRole("checkbox",{name:"เปลี่ยนรหัสผ่าน",exact:true}).uncheck();
      await dialog.getByRole("checkbox",{name:"เปลี่ยน Security PIN",exact:true}).check();
      await dialog.getByLabel("Security PIN",{exact:true}).fill("1234");
      await dialog.getByRole("checkbox",{name:"เปลี่ยน Security PIN",exact:true}).uncheck();
      const body=dialog.getByLabel("ข้อมูลผู้ใช้ระบบ IT");
      if (height===480) {
        const scroll=await body.evaluate(el=>{el.scrollTop=el.scrollHeight;return {top:el.scrollTop,max:el.scrollHeight-el.clientHeight};});
        assert.ok(scroll.max>0 && scroll.top>0);
      }
      await checkBounds(save); await checkBounds(cancel);
      await save.click();
      await dialog.waitFor({state:"hidden"});
      assert.equal(writes.length,1);
      assert.equal(writes[0].password,"");
      assert.equal(writes[0].security_pin,"");
      console.log("IT_USER_BROWSER_FIXTURE_PASS",width,height);
    } finally { await page.close(); }
  }
} finally { await browser?.close(); await rm(dir,{recursive:true,force:true}); }
