import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const API_ROOT = path.resolve(__dirname, "../app/api");

type AuthKind =
  | "public"
  | "public-rate-limited"
  | "staff"
  | "cron"
  | "mixed";

/** Expected auth posture per route file (relative to app/api). */
const ROUTE_AUTH: Record<string, { kind: AuthKind; notes?: string }> = {
  "patient-verify/route.ts": {
    kind: "public",
    notes: "CF-04A disabled — DOB/phone is not authentication (410)",
  },
  "checkin/route.ts": {
    kind: "public",
    notes: "CF-04A disabled legacy check-in (410)",
  },
  "patients/route.ts": {
    kind: "mixed",
    notes: "GET staff CF-03 search; POST legacy disabled (410)",
  },
  "patient/verify/request/route.ts": {
    kind: "public-rate-limited",
    notes: "email ownership challenge",
  },
  "patient/verify/confirm/route.ts": {
    kind: "public-rate-limited",
    notes: "email proof cookie",
  },
  "patient/register/route.ts": {
    kind: "public-rate-limited",
    notes: "email-proof cookie + CSRF header/origin",
  },
  "patient/session/route.ts": {
    kind: "public",
    notes: "GET patient cookie session; DELETE logout",
  },
  "staff/patients/route.ts": {
    kind: "staff",
    notes: "receptionist registration (CF-08 admin excluded)",
  },
  "staff/patients/link-email/route.ts": {
    kind: "staff",
    notes: "receptionist email linkage (CF-08 admin excluded)",
  },
  "staff/patients/search/route.ts": {
    kind: "staff",
    notes: "readable patient search for desk workflows",
  },
  "appointments/availability/route.ts": {
    kind: "public-rate-limited",
    notes: "clinic-first public availability, with previous-doctor results scoped to a verified patient session",
  },
  "clinic/revision/route.ts": { kind: "public", notes: "fingerprint of public clinic branding and hours only" },
  "patient/track/route.ts": {
    kind: "public-rate-limited",
    notes: "authenticated patient tracking via session + checkRateLimit",
  },
  "visits/arrival/route.ts": {
    kind: "public-rate-limited",
    notes: "patient signal or staff confirm; rate-limited",
  },
  "visits/history/route.ts": {
    kind: "public",
    notes: "patient session completed-visit history",
  },
  "queue/staff/route.ts": {
    kind: "staff",
    notes: "CF-03 staff queue board and transitions",
  },
  "queue/public/route.ts": {
    kind: "public-rate-limited",
    notes: "GET sanitized public_queue_display; POST legacy-unavailable",
  },
  "queue/route.ts": { kind: "public", notes: "legacy lookup retired; staff board delegates to the authorized route" },
  "appointments/route.ts": {
    kind: "public",
    notes: "CF-04C patient/staff booking; CSRF + session gates",
  },
  "appointments/[ref]/route.ts": {
    kind: "public",
    notes: "CF-04C legacy cancel-by-ref unavailable (410)",
  },
  "doctors/route.ts": { kind: "public-rate-limited" },
  "doctors/availability/route.ts": { kind: "public", notes: "retired availability endpoint" },
  "appointment-types/route.ts": { kind: "public", notes: "retired appointment types" },
  "rooms/route.ts": { kind: "mixed", notes: "active rooms public; ?all=1 staff" },
  "health/route.ts": { kind: "public-rate-limited" },
  "auth/register/route.ts": { kind: "public", notes: "always 405" },
  "auth/login/route.ts": {
    kind: "public-rate-limited",
    notes: "staff login POST; credentials in body only",
  },
  "auth/logout/route.ts": { kind: "public", notes: "clears Auth session cookies" },
  "auth/session/route.ts": { kind: "staff", notes: "verified Auth + active staff_profiles" },
  "queue/transition/route.ts": {
    kind: "staff",
    notes: "clinical roles; actor from session; spoof staffId rejected",
  },
  "push/subscribe/route.ts": {
    kind: "public",
    notes: "Legacy Web Push disabled",
  },
  "email-verify/send/route.ts": {
    kind: "public",
    notes: "retired legacy send, use patient verification",
  },
  "email-verify/confirm/route.ts": {
    kind: "public",
    notes: "retired legacy confirm, use patient verification",
  },
  "queue/analytics/route.ts": { kind: "public", notes: "retired legacy analytics" },
  "queue/actions/route.ts": {
    kind: "public",
    notes: "CF-04A disabled legacy queue actions (410)",
  },
  "queue/[id]/call/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "queue/[id]/done/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "queue/[id]/skip/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "queue/[id]/recall/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "queue/[id]/no-show/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "queue/[id]/present/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "queue/[id]/return/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "queue/[id]/pull-nurse/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "queue/[id]/complete-triage/route.ts": {
    kind: "public",
    notes: "CF-04A disabled; use /api/queue/transition",
  },
  "admin/doctors/route.ts": { kind: "staff", notes: "admin role required (legacy schedules)" },
  "admin/staff/route.ts": { kind: "staff", notes: "admin role required" },
  "admin/settings/route.ts": { kind: "staff", notes: "CF-08 retired legacy display settings (410)" },
  "admin/overview/route.ts": { kind: "staff", notes: "admin overview counts" },
  "admin/clinic-settings/route.ts": { kind: "staff", notes: "single clinic branding" },
  "admin/services/route.ts": { kind: "staff", notes: "clinic_services admin" },
  "admin/rooms/route.ts": { kind: "staff", notes: "rooms admin CF-03" },
  "admin/booking-settings/route.ts": { kind: "staff", notes: "clinic_booking_settings" },
  "admin/schedules/route.ts": { kind: "staff", notes: "operating hours + availability" },
  "admin/audit/route.ts": { kind: "staff", notes: "audit_events history" },
  "visits/[visitId]/assessment/route.ts": {
    kind: "staff",
    notes: "CF-09 nurse/doctor only; care assignment enforced in DB functions",
  },
  "cron/reminders/route.ts": { kind: "public", notes: "scheduled reminders disabled" },
};

function listRouteFiles(dir: string, prefix = ""): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listRouteFiles(full, rel));
    } else if (entry.name === "route.ts") {
      files.push(rel);
    }
  }
  return files.sort();
}

function readRoute(relativePath: string): string {
  return fs.readFileSync(path.join(API_ROOT, relativePath), "utf8");
}

describe("API route auth inventory", () => {
  const routeFiles = listRouteFiles(API_ROOT);

  it("documents every app/api route file", () => {
    expect(routeFiles.length).toBeGreaterThan(0);
    for (const file of routeFiles) {
      expect(ROUTE_AUTH[file], `missing auth classification for ${file}`).toBeDefined();
    }
    expect(Object.keys(ROUTE_AUTH).sort()).toEqual(routeFiles);
  });

  it("staff-only routes use withStaffAuth or requireStaff", () => {
    const staffOnly = Object.entries(ROUTE_AUTH)
      .filter(([, v]) => v.kind === "staff")
      .map(([k]) => k);

    for (const file of staffOnly) {
      const src = readRoute(file);
      const hasGuard =
        src.includes("withStaffAuth") ||
        src.includes("requireStaff") ||
        src.includes("getStaffSession");
      expect(hasGuard, `${file} should require staff auth`).toBe(true);
    }
  });

  it("cron routes use verifyCronAuth", () => {
    const cronRoutes = Object.entries(ROUTE_AUTH)
      .filter(([, v]) => v.kind === "cron")
      .map(([k]) => k);

    for (const file of cronRoutes) {
      const src = readRoute(file);
      expect(src.includes("verifyCronAuth"), `${file} should verify cron auth`).toBe(true);
    }
  });

  it("retires unsupported notification and public ticket entry points", async () => {
    const reminder = await import("../app/api/cron/reminders/route");
    const push = await import("../app/api/push/subscribe/route");
    const mail = await import("../app/api/email-verify/send/route");
    expect((await reminder.GET(new Request("http://localhost/api/cron/reminders"))).status).toBe(410);
    expect((await push.POST(new Request("http://localhost/api/push/subscribe", { method: "POST" }))).status).toBe(410);
    expect((await mail.POST(new Request("http://localhost/api/email-verify/send", { method: "POST" }))).status).toBe(410);
    expect(readRoute("queue/route.ts")).toMatch(/unavailableLegacyResponse\("Legacy public ticket lookup"\)/);
  });

  it("public-rate-limited routes use withRateLimit, withPatientVerifyRateLimit, or checkRateLimit", () => {
    const publicLimited = Object.entries(ROUTE_AUTH)
      .filter(([, v]) => v.kind === "public-rate-limited")
      .map(([k]) => k);

    for (const file of publicLimited) {
      const src = readRoute(file);
      const hasRateLimit =
        src.includes("withRateLimit") ||
        src.includes("withPatientVerifyRateLimit") ||
        src.includes("checkRateLimit");
      expect(hasRateLimit, `${file} should be rate-limited`).toBe(true);
    }
  });

  it("mixed routes protect staff-only branches", () => {
    const mixed = Object.entries(ROUTE_AUTH)
      .filter(([, v]) => v.kind === "mixed")
      .map(([k]) => k);

    for (const file of mixed) {
      const src = readRoute(file);
      const hasGuard =
        src.includes("withStaffAuth") || src.includes("requireStaff");
      expect(hasGuard, `${file} should gate staff branches`).toBe(true);
    }
  });
});

describe("public queue endpoint safety", () => {
  it("GET /api/queue/public uses sanitized public_queue_display projection", () => {
    const src = readRoute("queue/public/route.ts");
    expect(src).toMatch(/getPublicDisplayPayload|public_queue_display/);
    expect(src).toMatch(/assertPublicPayloadSafe|PUBLIC_DISPLAY_FIELDS/);
    expect(src).not.toMatch(/from\("queue"\)|from\("checkins"\)|patients\(/);
    expect(src).not.toMatch(/phone|date_of_birth/);
    expect(src).toMatch(/withRateLimit/);
  });

  it("POST /api/queue/public is legacy-unavailable", () => {
    const src = readRoute("queue/public/route.ts");
    expect(src).toMatch(/unavailableLegacyResponse|withLegacyUnavailable/);
  });
});

describe("admin route role guards", () => {
  const adminRoutes = [
    "admin/doctors/route.ts",
    "admin/staff/route.ts",
    "admin/settings/route.ts",
    "admin/overview/route.ts",
    "admin/clinic-settings/route.ts",
    "admin/services/route.ts",
    "admin/rooms/route.ts",
    "admin/booking-settings/route.ts",
    "admin/schedules/route.ts",
    "admin/audit/route.ts",
  ];

  it("restricts all /api/admin routes to admin role", () => {
    for (const file of adminRoutes) {
      const src = readRoute(file);
      expect(
        src,
        `${file} should require admin via withStaffAuth or requireStaff`
      ).toMatch(/withStaffAuth\([\s\S]*?,\s*\["admin"\]\)|requireStaff\(\["admin"\]\)/);
      expect(src).toMatch(/\["admin"\]/);
    }
  });
});
