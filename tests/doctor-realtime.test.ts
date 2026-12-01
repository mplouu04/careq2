import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

/**
 * Static guardrails for the doctor activation propagation path.
 *
 * Runtime verification (that these SQL objects exist in the deployed database)
 * still requires running scripts/diagnose-doctor-realtime.sql against prod.
 * These tests only protect against source-level regressions.
 */

const ROOT = path.resolve(__dirname, "..");

function readMigration(name: string): string {
  return fs.readFileSync(
    path.join(ROOT, "supabase", "migrations", name),
    "utf8"
  );
}

describe("CF-03 security baseline guardrail", () => {
  it("RLS migration enables deny-by-default protections on staff and queue tables", () => {
    const src = readMigration("1002_cf03_rls_policies.sql");
    expect(src).toMatch(/ALTER TABLE staff_profiles ENABLE ROW LEVEL SECURITY\s*;/i);
    expect(src).toMatch(/ALTER TABLE queue_tickets ENABLE ROW LEVEL SECURITY\s*;/i);
    expect(src).toMatch(/CREATE POLICY queue_tickets_staff_rw ON queue_tickets/i);
  });
});

describe("CF-03 public display access guardrail", () => {
  it("grants anon/authenticated read to the display view, not private base tables", () => {
    const base = readMigration("1001_cf03_functions_and_grants.sql");
    const cf04e = readMigration("1009_cf04e_public_display.sql");
    expect(base).toMatch(/REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated/i);
    expect(cf04e).toMatch(/DROP VIEW IF EXISTS public_queue_display/i);
    expect(cf04e).toMatch(/GRANT SELECT ON public_queue_display TO anon, authenticated/i);
    expect(cf04e).not.toMatch(/patient_id|phone|date_of_birth/i);
  });
});

describe("doctor list Realtime invalidation wiring", () => {
  it("clinic-first patient booking does not depend on doctor-first catalog", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "components", "patient", "PatientBookingFlow.tsx"),
      "utf8"
    );
    expect(src).toMatch(/\/api\/appointments\/availability/);
    // Optional previous-doctor follow-up is allowed; doctor-first catalog is not.
    expect(src).not.toMatch(/useAppointmentBookingCatalog/);
    expect(src).not.toMatch(/BOOKING_DOCTORS|\/api\/doctors/);
  });

  it("staff queue board uses CF-03 queue APIs", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "components", "staff", "StaffQueueBoard.tsx"),
      "utf8"
    );
    expect(src).toMatch(/\/api\/queue\/staff/);
    expect(src).not.toMatch(/\/api\/queue\/\[id\]/);
  });

  it("admin staff module toggles via /api/admin/staff (CF-08 routes)", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "components", "admin", "modules", "StaffModule.tsx"),
      "utf8"
    );
    expect(src).toMatch(/\/api\/admin\/staff/);
    expect(src).toMatch(/toggle_active/);
  });

  it("toggleStaffActive broadcasts a doctors-changed event when the row is a doctor", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "lib", "services", "admin.service.ts"),
      "utf8"
    );
    expect(src).toMatch(/broadcastDoctorsChanged/);
    expect(src).toMatch(/current\.role === "doctor"/);
  });
});
