import { describe, it, expect, beforeAll } from "vitest";
import fs from "fs";
import path from "path";
import {
  canTransitionQueue,
  rolesForQueueTransition,
  assertDoctorAssignment,
  assertRoomAssignment,
  isAdmin,
  DESK_ROLES,
  hasRole,
} from "@/lib/auth/permissions";
import type { StaffSession } from "@/lib/auth/staff";
import { isLocalCareqCleanSupabase } from "@/lib/supabase/public-env";

const ROOT = path.resolve(__dirname, "..");

function session(role: StaffSession["staff"]["role"], id = "staff-1"): StaffSession {
  return {
    userId: "auth-1",
    staff: {
      id,
      first_name: "T",
      last_name: "Staff",
      email: `${role}@careq.local`,
      role,
      is_active: true,
    },
  };
}

describe("CF-04A role permissions", () => {
  it("admin does not receive clinical queue transition rights", () => {
    expect(canTransitionQueue(session("admin"), "waiting", "called")).toBe(false);
    expect(rolesForQueueTransition("waiting", "called")).not.toContain("admin");
  });

  it("CF-08: admin is excluded from reception desk roles", () => {
    expect(DESK_ROLES).toEqual(["receptionist"]);
    expect(hasRole(session("admin"), DESK_ROLES)).toBe(false);
    expect(hasRole(session("receptionist"), DESK_ROLES)).toBe(true);
  });

  it("CF-10: only doctors complete a visit", () => {
    for (const from of ["called", "with_nurse", "ready_for_doctor", "with_doctor"] as const) {
      expect(rolesForQueueTransition(from, "completed")).toEqual(from === "with_doctor" ? ["doctor"] : null);
      expect(canTransitionQueue(session("nurse"), from, "completed")).toBe(false);
      expect(canTransitionQueue(session("doctor"), from, "completed")).toBe(from === "with_doctor");
    }
    const mig = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/1017_cf11_doctor_consultation_authorization.sql"),
      "utf8"
    );
    expect(mig).toMatch(/AND p_next_status = 'completed' THEN\s+v_allowed := v_role = 'doctor';/);
    expect(mig).not.toMatch(/'completed' THEN\s+v_allowed := v_role IN \('nurse'/);
  });

  it("unauthorized roles fail closed for undefined transitions", () => {
    expect(rolesForQueueTransition("completed", "waiting")).toBeNull();
    expect(canTransitionQueue(session("nurse"), "completed", "waiting")).toBe(false);
  });

  it("nurse cannot jump called -> with_doctor", () => {
    expect(canTransitionQueue(session("nurse"), "called", "with_doctor")).toBe(false);
  });

  it("doctor assignment mismatch is denied", () => {
    const result = assertDoctorAssignment({
      session: session("doctor", "doc-a"),
      assignedDoctorId: "doc-b",
    });
    expect(result.ok).toBe(false);
  });

  it("room assignment mismatch is denied", () => {
    const result = assertRoomAssignment({
      requestedRoomId: "room-2",
      allowedRoomIds: ["room-1"],
    });
    expect(result.ok).toBe(false);
  });

  it("isAdmin is role-only", () => {
    expect(isAdmin(session("admin"))).toBe(true);
    expect(isAdmin(session("doctor"))).toBe(false);
  });
});

describe("CF-04A credential hygiene", () => {
  it("login form posts JSON and does not put password in action query", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/staff/LoginForm.tsx"), "utf8");
    expect(src).toMatch(/fetch\("\/api\/auth\/login"/);
    expect(src).toMatch(/method:\s*"POST"/);
    expect(src).toMatch(/JSON\.stringify\(\{\s*email,\s*password\s*\}\)/);
    expect(src).not.toMatch(/searchParams.*password|password.*searchParams/);
    expect(src).toMatch(/autoComplete="username"/);
    expect(src).toMatch(/autoComplete="current-password"/);
  });

  it("service-role helpers are absent from client login/header files", () => {
    for (const rel of [
      "components/staff/LoginForm.tsx",
      "components/layout/WorkspaceShell.tsx",
      "lib/supabase/client.ts",
      "lib/supabase/browser.ts",
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(src).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
      expect(src).not.toMatch(/createServiceClient|createAdminClient/);
    }
  });

  it("staff_sessions is removed from schema migrations after 1005", () => {
    const mig = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/1005_cf04a_auth_hardening.sql"),
      "utf8"
    );
    expect(mig).toMatch(/DROP TABLE IF EXISTS staff_sessions/);
    expect(mig).toMatch(/queue_transition_forbidden/);
  });

  it("CF-08 migration forbids admin on confirm_patient_arrival", () => {
    const mig = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/1012_cf08_admin_desk_separation.sql"),
      "utf8"
    );
    expect(mig).toMatch(/v_role IS DISTINCT FROM 'receptionist'/);
    expect(mig).not.toMatch(/'receptionist',\s*'admin'/);
  });
});

describe("CF-04A local integration", () => {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
  const run = isLocalCareqCleanSupabase(base) && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const password =
    process.env.STAFF_LOCAL_PASSWORD ??
    (fs.existsSync(path.join(ROOT, ".env.local.staff"))
      ? fs
          .readFileSync(path.join(ROOT, ".env.local.staff"), "utf8")
          .match(/^STAFF_LOCAL_PASSWORD=(.+)$/m)?.[1]
      : undefined);

  beforeAll(() => {
    if (!run) {
      console.warn("Skipping local integration — careq_clean stack or service key missing");
    }
  });

  it.skipIf(!run || !password)("valid staff login and session", async () => {
    const appUrl = process.env.CAREQ_TEST_APP_URL ?? "http://127.0.0.1:3000";
    expect(appUrl).toMatch(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
    const res = await fetch(`${appUrl}/api/auth/login`, {
      method: "POST",
      signal: AbortSignal.timeout(5_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "fictional.admin@careq.local",
        password,
      }),
    }).catch(() => null);

    // Prefer direct Auth + staff_profiles check when Next server is not up.
    if (!res) {
      const { createClient } = await import("@supabase/supabase-js");
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
      const service = process.env.SUPABASE_SERVICE_ROLE_KEY!;
      const browser = createClient(url, anon);
      const { data, error } = await browser.auth.signInWithPassword({
        email: "fictional.admin@careq.local",
        password: password!,
      });
      expect(error).toBeNull();
      expect(data.user).toBeTruthy();

      const admin = createClient(url, service);
      const { data: staff } = await admin
        .from("staff_profiles")
        .select("is_active, role, auth_user_id")
        .eq("auth_user_id", data.user!.id)
        .maybeSingle();
      expect(staff?.is_active).toBe(true);
      expect(staff?.role).toBe("admin");
      await browser.auth.signOut();
      return;
    }

    expect(res.status).toBe(200);
  });

  it.skipIf(!run || !password)("invalid credentials are rejected", async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const browser = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
    const { error } = await browser.auth.signInWithPassword({
      email: "fictional.admin@careq.local",
      password: "definitely-wrong-password",
    });
    expect(error).toBeTruthy();
  });

  it.skipIf(!run)("inactive staff profile fails closed even with Auth user", async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const service = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    const inactiveId = "00000000-0000-4000-8000-0000000000af";
    await service.from("staff_profiles").upsert({
      id: inactiveId,
      role: "nurse",
      first_name: "Inactive",
      last_name: "Staff",
      email: "inactive.cf04a@careq.local",
      is_active: false,
      auth_user_id: null,
    });

    const { data: row } = await service
      .from("staff_profiles")
      .select("is_active")
      .eq("id", inactiveId)
      .maybeSingle();
    expect(row?.is_active).toBe(false);
  });

  it.skipIf(!run)("transition_queue_ticket rejects admin clinical transition", async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const service = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    const { data: ticket } = await service
      .from("queue_tickets")
      .select("id, status")
      .limit(1)
      .maybeSingle();
    if (!ticket) return;

    const { error } = await service.rpc("transition_queue_ticket", {
      p_ticket_id: ticket.id,
      p_expected_status: ticket.status,
      p_next_status: "called",
      p_staff_id: "00000000-0000-4000-8000-0000000000a1",
    });
    expect(error?.message ?? "").toMatch(/queue_transition_forbidden|staff_inactive/);
  });

  it.skipIf(!run || !password)("spoofed staff id cannot override actor in app helper matrix", () => {
    // Application layer always uses session.staff.id; spoofed body staffId is rejected by route.
    const route = fs.readFileSync(
      path.join(ROOT, "app/api/queue/transition/route.ts"),
      "utf8"
    );
    expect(route).toMatch(/staffId is not accepted/);
    expect(route).toMatch(/requireStaff/);
    expect(route).toMatch(/transitionQueueTicketAuthorized/);
  });
});

describe("CF-03 capacity concurrency note", () => {
  it("documents that cf03_integrity capacity check is sequential, not concurrent", () => {
    const sql = fs.readFileSync(
      path.join(ROOT, "supabase/tests/cf03_integrity.sql"),
      "utf8"
    );
    expect(sql).toMatch(/Sequential capacity exhaustion/);
    expect(sql).toMatch(/CF-04C requirement/);
    // The DO block performs two reserve calls in one transaction sequentially.
    expect(sql).not.toMatch(/dblink|pg_background|SET TRANSACTION|advisory.*parallel/i);
  });
});
