import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

describe("lib/env", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.resetModules();
  });

  it("parses valid minimal env", async () => {
    process.env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      NODE_ENV: "test",
    };
    const { getEnvSafe } = await import("../lib/env");
    const env = getEnvSafe();
    expect(env?.NEXT_PUBLIC_SUPABASE_URL).toBe("https://example.supabase.co");
  });

  it("rejects mismatched Resend config", async () => {
    process.env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      RESEND_API_KEY: "re_test",
      NODE_ENV: "test",
    };
    const { getEnvSafe } = await import("../lib/env");
    expect(getEnvSafe()).toBeNull();
  });

  it("rejects mismatched VAPID config", async () => {
    process.env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: "only-public",
      NODE_ENV: "test",
    };
    const { getEnvSafe } = await import("../lib/env");
    expect(getEnvSafe()).toBeNull();
  });
});

describe("lib/email sendAppointmentReminder", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("skips send when Resend is not configured", async () => {
    process.env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      NODE_ENV: "test",
    };
    const { sendAppointmentReminder } = await import("../lib/email");
    const result = await sendAppointmentReminder({
      to: "patient@example.com",
      patientName: "Ana Cruz",
      referenceNumber: "APT20260607001",
      appointmentDate: "Sunday, June 7, 2026",
      appointmentTime: "9:00 AM",
      doctorName: "Dr. Santos",
      clinicName: "Care Clinic",
      clinicAddress: "123 Main St",
      statusUrl: "http://localhost:3000/status/APT20260607001",
    });
    expect(result).toEqual({
      ok: false,
      error: "Email provider not configured",
      retryable: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps provider response bodies and transport exceptions out of warnings", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
    vi.stubEnv("RESEND_API_KEY", "fictional-provider-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "sender@example.test");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const secret = "person@example.test code 123456";
    try {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ message: secret }), { status: 429 }));
      vi.mocked(fetch).mockRejectedValueOnce(new Error(secret));
      const { sendEmailVerificationCode } = await import("../lib/email");
      const payload = { to: "person@example.test", code: "123456", clinicName: "Fictional Clinic" };
      expect(await sendEmailVerificationCode(payload)).toEqual({
        ok: false, error: "Email provider HTTP 429", retryable: true,
      });
      expect(await sendEmailVerificationCode(payload)).toEqual({
        ok: false, error: "Email transport failed", retryable: true,
      });
      expect(JSON.stringify(warn.mock.calls)).not.toMatch(/person@example\.test|123456|fictional-provider-key/);
    } finally {
      warn.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});

describe("lib/cron-auth verifyCronAuth", () => {
  afterEach(() => {
    delete process.env.CRON_SECRET;
    vi.resetModules();
  });

  it("returns 503 when CRON_SECRET is missing", async () => {
    const { verifyCronAuth } = await import("../lib/cron-auth");
    const res = verifyCronAuth(new Request("http://localhost/api/cron/reminders"));
    expect(res?.status).toBe(503);
  });

  it("returns null for valid bearer token", async () => {
    process.env.CRON_SECRET = "test-secret-min-16-chars";
    const { verifyCronAuth } = await import("../lib/cron-auth");
    const res = verifyCronAuth(
      new Request("http://localhost/api/cron/reminders", {
        headers: { authorization: "Bearer test-secret-min-16-chars" },
      })
    );
    expect(res).toBeNull();
  });
});
