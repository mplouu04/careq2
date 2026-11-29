import { describe, it, expect } from "vitest";
import { assertPatientMutationOrigin } from "@/lib/patient/csrf";

describe("CF-04B CSRF origin hardening", () => {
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
    const req = new Request("http://127.0.0.1:3000/api/patient/register", {
      method: "POST",
      headers: {
        Origin: "http://127.0.0.1:3000",
        "content-type": "application/json",
      },
    });
    expect(assertPatientMutationOrigin(req)).toBe(true);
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
});
