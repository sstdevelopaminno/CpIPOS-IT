import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readEnv, readRequiredEnv } from "../../src/lib/env";

afterEach(() => vi.unstubAllEnvs());

describe("preview environment isolation", () => {
  it("does not use baked-in primary database or alias defaults in preview", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    for (const key of ["CPIPOS_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "IT_SUPABASE_URL", "CPIPOS_COMMUNICATIONS_EDGE_URL", "CPIPOS_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
      vi.stubEnv(key, undefined);
    }
    expect(readEnv("CPIPOS_SUPABASE_URL")).toBeUndefined();
    expect(readEnv("NEXT_PUBLIC_SUPABASE_URL")).toBeUndefined();
    expect(readEnv("IT_SUPABASE_URL")).toBeUndefined();
    expect(readEnv("CPIPOS_COMMUNICATIONS_EDGE_URL")).toBeUndefined();
    expect(readEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY")).toBeUndefined();
    expect(() => readRequiredEnv("CPIPOS_SUPABASE_URL")).toThrow();
  });

  it("recognizes the public preview marker and retains explicit configuration", () => {
    vi.stubEnv("VERCEL_ENV", undefined);
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "preview");
    vi.stubEnv("IT_SUPABASE_URL", undefined);
    expect(readEnv("IT_SUPABASE_URL")).toBeUndefined();
    vi.stubEnv("IT_SUPABASE_URL", "https://staging.example.invalid");
    expect(readEnv("IT_SUPABASE_URL")).toBe("https://staging.example.invalid");
  });

  it("preserves the existing non-preview defaults", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "production");
    vi.stubEnv("CPIPOS_SUPABASE_URL", undefined);
    expect(readEnv("CPIPOS_SUPABASE_URL")).toBeTruthy();
  });

  it("requires distinct LINE signing configuration before the legacy fallback", () => {
    const source = readFileSync(resolve(process.cwd(), "src/lib/support-chat/line-support-auth.ts"), "utf8");
    const section = source.slice(source.indexOf("function sessionSecret()"), source.indexOf("function lineLoginChannelId()"));
    const boundary = section.indexOf("const explicit");
    expect(boundary).toBeGreaterThan(0);
    const preview = section.slice(0, boundary);
    expect(preview).toContain('process.env.VERCEL_ENV === "preview"');
    expect(preview).toContain("process.env.LINE_SUPPORT_PREVIEW_SESSION_SECRET");
    expect(preview).toContain("preview.length < 32");
    expect(preview).toContain("preview === production");
    expect(preview).toContain("preview === communicationsRoot");
    expect(preview).toContain("503");
    expect(preview).toContain("return preview;");
    expect(preview).not.toContain("return production");
    expect(preview).not.toContain("createHmac");
  });
});
