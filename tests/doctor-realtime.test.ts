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
    const src = readMigration("1001_cf03_functions_and_grants.sql");
    expect(src).toMatch(/CREATE OR REPLACE VIEW public_queue_display/i);
    expect(src).toMatch(/REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated/i);
    expect(src).toMatch(/GRANT SELECT ON public_queue_display TO anon, authenticated/i);
  });
});

describe("doctor list Realtime invalidation wiring", () => {
  it("booking catalog subscribes to the doctors broadcast topic", () => {
    const src = fs.readFileSync(
      path.join(
        ROOT,
        "components",
        "patient",
        "useAppointmentBookingCatalog.ts"
      ),
      "utf8"
    );
    expect(src).toMatch(/DOCTORS_BROADCAST_TOPIC/);
    expect(src).toMatch(/DOCTORS_BROADCAST_EVENT/);
    expect(src).toMatch(/refetchInterval:\s*60_000/);
    expect(src).toMatch(/refetchOnWindowFocus:\s*true/);
  });

  it("staff dashboard subscribes to the doctors broadcast topic", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "components", "staff", "DashboardQueue.tsx"),
      "utf8"
    );
    expect(src).toMatch(/DOCTORS_BROADCAST_TOPIC/);
    expect(src).toMatch(/DOCTORS_BROADCAST_EVENT/);
  });

  it("admin toggle mutation invalidates the public doctors list", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "components", "admin", "AdminPanel.tsx"),
      "utf8"
    );
    expect(src).toMatch(
      /toggleStaffMutation[\s\S]{0,1500}queryKeys\.doctors\.list\(\)/
    );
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
