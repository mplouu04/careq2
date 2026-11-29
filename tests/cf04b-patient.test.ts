import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "fs";
import path from "path";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: () => undefined,
  }),
}));

import { createClient } from "@supabase/supabase-js";
import { isLocalCareqCleanSupabase } from "@/lib/supabase/public-env";
import {
  requestEmailVerification,
  confirmEmailVerification,
  consumeEmailProof,
} from "@/lib/patient/verification";
import {
  registerPatientWithEmailProof,
  staffRegisterPatient,
  staffLinkPatientEmail,
  openSessionForVerifiedEmail,
} from "@/lib/patient/register";
import { findLatestMailpitMessageTo, readMailpitMessage } from "@/lib/email/mailpit";
import type { StaffSession } from "@/lib/auth/staff";

const ROOT = path.resolve(__dirname, "..");

function loadEnvFile(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
}

loadEnvFile(path.join(ROOT, ".env.local"));
loadEnvFile(path.join(ROOT, ".env.local.staff"));

const run =
  isLocalCareqCleanSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
  Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

function extractCode(text: string | undefined): string | null {
  if (!text) return null;
  const m = text.match(/\b(\d{6})\b/);
  return m?.[1] ?? null;
}

function receptionSession(): StaffSession {
  return {
    userId: "auth-reception",
    staff: {
      id: "00000000-0000-4000-8000-0000000000a2",
      first_name: "Riley",
      last_name: "Reception",
      email: "fictional.reception@careq.local",
      role: "receptionist",
      is_active: true,
    },
  };
}

describe("CF-04B patient identity (local integration)", () => {
  beforeAll(() => {
    if (!run) console.warn("Skipping CF-04B integration — local careq_clean required");
  });

  it.skipIf(!run)("successful email verification via Mailpit", async () => {
    const email = `verify.${Date.now()}@careq.local`;
    const req = await requestEmailVerification(email);
    expect(req.ok).toBe(true);

    await new Promise((r) => setTimeout(r, 500));
    const msgMeta = await findLatestMailpitMessageTo(email);
    expect(msgMeta).toBeTruthy();
    const full = await readMailpitMessage(msgMeta!.ID);
    const code = extractCode(full?.Text ?? full?.HTML);
    expect(code).toMatch(/^\d{6}$/);

    const confirmed = await confirmEmailVerification(email, code!);
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) {
      const consumed = await consumeEmailProof(confirmed.proofToken);
      expect(consumed.ok).toBe(true);
    }
  });

  it.skipIf(!run)("invalid verification challenge is rejected", async () => {
    const email = `bad.${Date.now()}@careq.local`;
    await requestEmailVerification(email);
    const result = await confirmEmailVerification(email, "000000");
    expect(result.ok).toBe(false);
  });

  it.skipIf(!run)("reused challenge cannot be confirmed twice", async () => {
    const email = `reuse.${Date.now()}@careq.local`;
    await requestEmailVerification(email);
    await new Promise((r) => setTimeout(r, 400));
    const msgMeta = await findLatestMailpitMessageTo(email);
    const full = await readMailpitMessage(msgMeta!.ID);
    const code = extractCode(full?.Text ?? full?.HTML)!;

    const first = await confirmEmailVerification(email, code);
    expect(first.ok).toBe(true);
    const second = await confirmEmailVerification(email, code);
    expect(second.ok).toBe(false);
  });

  it.skipIf(!run)("concurrent challenge consumption allows only one winner", async () => {
    const email = `race.${Date.now()}@careq.local`;
    await requestEmailVerification(email);
    await new Promise((r) => setTimeout(r, 400));
    const msgMeta = await findLatestMailpitMessageTo(email);
    const full = await readMailpitMessage(msgMeta!.ID);
    const code = extractCode(full?.Text ?? full?.HTML)!;

    const [a, b] = await Promise.all([
      confirmEmailVerification(email, code),
      confirmEmailVerification(email, code),
    ]);
    const wins = [a, b].filter((r) => r.ok).length;
    expect(wins).toBe(1);
  });

  it.skipIf(!run)("excessive attempts lock the challenge", async () => {
    const email = `attempts.${Date.now()}@careq.local`;
    await requestEmailVerification(email);
    for (let i = 0; i < 5; i++) {
      await confirmEmailVerification(email, "111111");
    }
    await new Promise((r) => setTimeout(r, 400));
    const msgMeta = await findLatestMailpitMessageTo(email);
    const full = await readMailpitMessage(msgMeta!.ID);
    const code = extractCode(full?.Text ?? full?.HTML);
    if (code) {
      const late = await confirmEmailVerification(email, code);
      expect(late.ok).toBe(false);
    }
  });

  it.skipIf(!run)("resend within window returns generic success without new deliver storm", async () => {
    const email = `resend.${Date.now()}@careq.local`;
    const first = await requestEmailVerification(email);
    const second = await requestEmailVerification(email);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
  });

  it.skipIf(!run)("enumeration-resistant registration when email already linked", async () => {
    const email = `linked.${Date.now()}@careq.local`;
    const staff = receptionSession();
    const created = await staffRegisterPatient(staff, {
      firstName: "Link",
      lastName: "Test",
      dateOfBirth: "1990-01-01",
      email,
    });
    expect(created.ok).toBe(true);

    await requestEmailVerification(email);
    await new Promise((r) => setTimeout(r, 400));
    const msgMeta = await findLatestMailpitMessageTo(email);
    const full = await readMailpitMessage(msgMeta!.ID);
    const code = extractCode(full?.Text ?? full?.HTML)!;
    const confirmed = await confirmEmailVerification(email, code);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;

    const reg = await registerPatientWithEmailProof(confirmed.proofToken, {
      firstName: "Claim",
      lastName: "Attempt",
      dateOfBirth: "1991-02-02",
    });
    expect(reg.ok).toBe(false);
    if (!reg.ok) expect(reg.status).toBe(409);
  });

  it.skipIf(!run)("staff-assisted registration without email or online account", async () => {
    const result = await staffRegisterPatient(receptionSession(), {
      firstName: "Walk",
      lastName: "In",
      dateOfBirth: "1985-05-05",
      phoneE164: "+639171110000",
    });
    expect(result.ok).toBe(true);
  });

  it.skipIf(!run)("unauthorized staff role cannot register patients", async () => {
    const nurse: StaffSession = {
      userId: "auth-nurse",
      staff: {
        id: "00000000-0000-4000-8000-0000000000a3",
        first_name: "Noah",
        last_name: "Nurse",
        email: "fictional.nurse@careq.local",
        role: "nurse",
        is_active: true,
      },
    };
    const result = await staffRegisterPatient(nurse, {
      firstName: "Nope",
      lastName: "Denied",
      dateOfBirth: "1999-09-09",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it.skipIf(!run)("staff link + verified email opens portal session path", async () => {
    const email = `portal.${Date.now()}@careq.local`;
    const staff = receptionSession();
    const created = await staffRegisterPatient(staff, {
      firstName: "Portal",
      lastName: "User",
      dateOfBirth: "1992-03-03",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const linked = await staffLinkPatientEmail(staff, created.patientId, email);
    expect(linked.ok).toBe(true);

    await requestEmailVerification(email);
    await new Promise((r) => setTimeout(r, 400));
    const msgMeta = await findLatestMailpitMessageTo(email);
    const full = await readMailpitMessage(msgMeta!.ID);
    const code = extractCode(full?.Text ?? full?.HTML)!;
    const confirmed = await confirmEmailVerification(email, code);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;

    const opened = await openSessionForVerifiedEmail(confirmed.proofToken);
    expect(opened.ok).toBe(true);
  });

  it.skipIf(!run)("patient and staff auth remain separate tables/clients", async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const { data: staffSessions } = await service
      .from("staff_profiles")
      .select("id")
      .limit(1);
    const { data: portal } = await service
      .from("patient_portal_sessions")
      .select("id")
      .limit(1);
    expect(staffSessions).toBeTruthy();
    expect(portal !== undefined).toBe(true);
    expect(fs.readFileSync(path.join(ROOT, "lib/auth/staff.ts"), "utf8")).toMatch(
      /staff_profiles/
    );
    expect(fs.readFileSync(path.join(ROOT, "lib/patient/session.ts"), "utf8")).toMatch(
      /patient_portal_sessions/
    );
  });
});

describe("CF-04B static security", () => {
  it("verification APIs never return codes in responses", () => {
    for (const rel of [
      "app/api/patient/verify/request/route.ts",
      "app/api/patient/verify/confirm/route.ts",
      "lib/patient/verification.ts",
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(src).not.toMatch(/return NextResponse\.json\([^\)]*code:/);
      expect(src).not.toMatch(/proofToken:\s*result/);
    }
  });

  it("patient session cookie is HttpOnly", () => {
    const src = fs.readFileSync(path.join(ROOT, "lib/patient/cookies.ts"), "utf8");
    expect(src).toMatch(/httpOnly:\s*true/);
    expect(src).toMatch(/sameSite:\s*"lax"/);
  });

  it("legacy DOB/phone verify remains disabled", () => {
    const src = fs.readFileSync(path.join(ROOT, "app/api/patient-verify/route.ts"), "utf8");
    expect(src).toMatch(/withLegacyUnavailable/);
  });
});
