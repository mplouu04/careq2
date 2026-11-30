import { describe, expect, it } from "vitest";
import { safePatientReturnTo } from "@/lib/patient/return-to";

describe("safePatientReturnTo", () => {
  it("allows known patient destinations", () => {
    expect(safePatientReturnTo("/patient/book")).toBe("/patient/book");
    expect(safePatientReturnTo("/patient/track")).toBe("/patient/track");
    expect(safePatientReturnTo("/patient/here")).toBe("/patient/here");
    expect(safePatientReturnTo("/patient/visits")).toBe("/patient/visits");
  });

  it("keeps booking draft query keys only", () => {
    expect(
      safePatientReturnTo(
        "/patient/book?service=abc&date=2026-12-01&slot=def&evil=1"
      )
    ).toBe("/patient/book?service=abc&date=2026-12-01&slot=def");
  });

  it("rejects open redirects", () => {
    expect(safePatientReturnTo("https://evil.example/phish")).toBe("/patient/book");
    expect(safePatientReturnTo("//evil.example")).toBe("/patient/book");
    expect(safePatientReturnTo("/login")).toBe("/patient/book");
    expect(safePatientReturnTo("/admin")).toBe("/patient/book");
    expect(safePatientReturnTo("/dashboard")).toBe("/patient/book");
  });
});
