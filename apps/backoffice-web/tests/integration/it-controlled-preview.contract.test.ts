import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
const src = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("IT controlled preview deployment boundaries", () => {
  const service = src("src/lib/development-control.ts");
  const route = src("src/app/api/it-admin/v1/development/deployments/route.ts");
  const workflow = src("../../.github/workflows/it-controlled-preview.yml");
  it("queues only a distinct protected workflow and never direct IT production", () => {
    const request = service.slice(service.indexOf("async function requestItControlledPreview("), service.indexOf("export async function triggerVercelDeployment("));
    expect(request).toContain("it-controlled-preview.yml/dispatches");
    expect(request).toContain("CPIPOS_IT_CONTROLLED_PREVIEW_ENABLED");
    expect(request).toContain("candidate_sha: sha");
    expect(request).not.toContain("vercelJson");
    expect(request).not.toContain("deploy-store-registration-production.yml");
    expect(service).toContain("return requestItControlledPreview(repo, ref)");
    expect(service).toContain("development_it_release_hold");
    expect(service).toContain("development_it_merge_hold");
    expect(route).toContain("requireItSupportPin(context, body.pin");
    expect(route).toContain("validDeploymentTarget(body.target)");
  });
  it("preserves verify-only default and explicit preview identity with no production mode", () => {
    expect(workflow).toContain("default: true");
    expect(workflow).toContain("IT_PREVIEW_ISOLATION_SHA");
    expect(workflow).toContain("CPI Security Gate");
    expect(workflow).toContain("IT_VERCEL_PREVIEW_TOKEN");
    expect(workflow).toContain("candidate_sha");
    expect(workflow).toContain("prj_41vfoeFP7u1W1TJV0Gcg8nAJ8EYl");
    expect(workflow).not.toContain("--prod");
    expect(workflow).not.toContain("vercel promote");
    expect(JSON.parse(src("vercel.json")).git.deploymentEnabled).toBe(false);
  });
});
