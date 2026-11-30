import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
  };
});

/**
 * CF-04B retired DOB+phone authentication. The legacy route must stay disabled (410)
 * so bookmarks cannot revive that auth path. Enumeration-safe email OTP lives under
 * /api/patient/verify/*.
 */
describe("POST /api/patient-verify (retired)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("returns 410 Gone for DOB+phone verify attempts", async () => {
    const { POST } = await import("@/app/api/patient-verify/route");
    const res = await POST(
      new Request("http://localhost/api/patient-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dob: "1990-01-01", phoneLast7: "1234567" }),
      })
    );
    expect(res.status).toBe(410);
    const json = await res.json();
    expect(json.code).toBe("LEGACY_ENDPOINT_DISABLED");
  });

  it("returns the same 410 for malformed bodies (no field hints)", async () => {
    const { POST } = await import("@/app/api/patient-verify/route");
    const bad = await POST(
      new Request("http://localhost/api/patient-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      })
    );
    const empty = await POST(
      new Request("http://localhost/api/patient-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    expect(bad.status).toBe(410);
    expect(empty.status).toBe(410);
    expect(await bad.json()).toEqual(await empty.json());
  });
});
