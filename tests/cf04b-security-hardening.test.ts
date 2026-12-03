import { afterEach, describe, it, expect, vi } from "vitest";
import { assertPatientMutationOrigin } from "@/lib/patient/csrf";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";

describe("CF-04B CSRF origin hardening", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("rejects explicit invalid Origin even when custom header is present", () => {
    const req = new Request("http://127.0.0.1:3000/api/patient/register", {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        "x-careq-patient": "1",
        "content-type": "application/json",
      },
    });
    expect(assertPatientMutationOrigin(req)).toBe(false);
  });

  it("accepts matching local Origin", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    const req = new Request("http://127.0.0.1:3000/api/patient/register", {
      method: "POST",
      headers: {
        Origin: "http://127.0.0.1:3000",
        "content-type": "application/json",
      },
    });
    expect(assertPatientMutationOrigin(req)).toBe(true);
  });

  it("rejects localhost in hosted production and fails closed without an origin configuration", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://clinic.example");
    const request = (origin?: string) => new Request("https://clinic.example/api/patient/register", {
      method: "POST",
      headers: origin ? { Origin: origin, "x-careq-patient": "1" } : { "x-careq-patient": "1" },
    });
    expect(assertPatientMutationOrigin(request("http://127.0.0.1:3000"))).toBe(false);
    expect(assertPatientMutationOrigin(request("https://clinic.example"))).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);
    expect(assertPatientMutationOrigin(request())).toBe(false);
  });

  it("accepts only the configured local origin in a disposable production build", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3039");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54341");
    vi.stubEnv("CAREQ_TEST_DATABASE_TOKEN", "a".repeat(64));
    const request = (origin: string) => new Request("http://127.0.0.1:3039/api/patient/register", {
      method: "POST",
      headers: { Origin: origin, "x-careq-patient": "1" },
    });
    expect(assertPatientMutationOrigin(request("http://127.0.0.1:3039"))).toBe(true);
    expect(assertPatientMutationOrigin(request("http://127.0.0.1:3000"))).toBe(false);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(assertPatientMutationOrigin(request("http://127.0.0.1:3039"))).toBe(false);
  });

  it("rejects cross-site fetch without Origin even with custom header", () => {
    const req = new Request("http://127.0.0.1:3000/api/patient/register", {
      method: "POST",
      headers: {
        "sec-fetch-site": "cross-site",
        "x-careq-patient": "1",
      },
    });
    expect(assertPatientMutationOrigin(req)).toBe(false);
  });

  it("uses the browser-facing Host when Next.js supplies an internal URL", async () => {
    const request = (origin: string) => new NextRequest("http://localhost:3019/api/staff/patients", {
      method: "POST",
      headers: { Host: "127.0.0.1:3019", Origin: origin, "x-careq-patient": "1" },
    });
    expect((await middleware(request("http://127.0.0.1:3019"))).headers.get("x-middleware-next")).toBe("1");
    expect((await middleware(request("https://outside.example"))).status).toBe(403);
  });
});
