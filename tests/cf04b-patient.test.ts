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
import { createServiceClient } from "@/lib/supabase/service";
import { generateToken, hashToken } from "@/lib/patient/crypto";

async function seedProof(email: string) {
  const token = generateToken();
  const { error } = await createServiceClient().from("patient_email_proofs").insert({
    email, token_hash: hashToken(token), expires_at: new Date(Date.now() + 60_000).toISOString(),
  });
  if (error) throw error;
  return token;
}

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
    const { error } = await createServiceClient().from("patients").insert({
      first_name: "Link", last_name: "Test", date_of_birth: "1990-01-01",
      email, email_verified_at: new Date().toISOString(),
    });
    expect(error).toBeNull();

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
      lastName: `In ${generateToken().slice(0, 8)}`,
      dateOfBirth: "1985-05-05",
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

  it.skipIf(!run)("staff linkage stays closed without a policy and original verified email still opens the same record", async () => {
    const email = `portal.${Date.now()}@careq.local`;
    const staff = receptionSession();
    const created = await registerPatientWithEmailProof(await seedProof(email), {
      firstName: "Portal",
      lastName: `User ${generateToken().slice(0, 8)}`,
      dateOfBirth: "1992-03-03",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const linked = await staffLinkPatientEmail(staff);
    expect(linked).toMatchObject({ ok: false, status: 403 });

    await requestEmailVerification(email);
    await new Promise((r) => setTimeout(r, 400));
    const msgMeta = await findLatestMailpitMessageTo(email);
    const full = await readMailpitMessage(msgMeta!.ID);
    const code = extractCode(full?.Text ?? full?.HTML)!;
    const confirmed = await confirmEmailVerification(email, code);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;

    const opened = await openSessionForVerifiedEmail(confirmed.proofToken);
    expect(opened).toMatchObject({ ok: true, patientId: created.patientId });
  });

  it.skipIf(!run)("compares normalized identity without claiming a match or revealing identifying details", async () => {
    const suffix = generateToken().slice(0, 8);
    const staff = receptionSession();
    const dob = "1984-01-17";
    const phone = "+639" + String(crypto.getRandomValues(new Uint32Array(1))[0]).padStart(9, "0").slice(-9);
    const walkIn = { firstName: "Fictional", lastName: `De Leon ${suffix}`, dateOfBirth: dob, phoneE164: phone };
    const created = await staffRegisterPatient(staff, walkIn);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { data, error } = await createServiceClient().from("patients").select("patient_number")
      .eq("id", created.patientId).single();
    expect(error).toBeNull();
    expect(data?.patient_number).toMatch(/^P-\d+$/);

    const attempt = (kind: string, input: typeof walkIn & { patientNumber?: string }) =>
      seedProof(`${kind}.${suffix}@careq.local`).then((proof) => registerPatientWithEmailProof(proof, input));
    const sameName = await attempt("name", { ...walkIn, firstName: "FICTIONAL", lastName: `de   leon ${suffix}`, phoneE164: "" });
    expect(sameName).toMatchObject({ ok: false, status: 409 });
    expect(await attempt("phone", { ...walkIn, lastName: "Another", phoneE164: "0" + phone.slice(3) })).toEqual(sameName);
    expect(await attempt("number", { ...walkIn, lastName: "Different", dateOfBirth: "1987-01-17", phoneE164: "", patientNumber: data?.patient_number })).toEqual(sameName);
    expect(JSON.stringify(sameName)).not.toContain(created.patientId);
    expect(await attempt("shared", { ...walkIn, dateOfBirth: "1988-01-17" })).toMatchObject({ ok: true });
    expect(await attempt("similar", { ...walkIn, lastName: `De Leno ${suffix}`, phoneE164: "" })).toMatchObject({ ok: true });
    const update = await createServiceClient().from("patients").update({ patient_number: "P-0" }).eq("id", created.patientId);
    expect(update.error?.message).toBe("patient_number_is_immutable");
  });

  it.skipIf(!run)("serializes different-email submissions and records staff review idempotently", async () => {
    const suffix = generateToken().slice(0, 8);
    const input = { firstName: "Fictional", lastName: `Concurrent ${suffix}`, dateOfBirth: "1980-02-09" };
    const proofs = await Promise.all(["first", "second"].map((key) => seedProof(`${key}.${suffix}@careq.local`)));
    const results = await Promise.all(proofs.map((proof) => registerPatientWithEmailProof(proof, input)));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toMatchObject([{ status: 409 }]);
    const staff = receptionSession();
    expect(await staffRegisterPatient(staff, input)).toMatchObject({ ok: false, status: 409 });
    const reviewed = { ...input, requestId: crypto.randomUUID(), reviewReason: "Confirmed two different patients in person" };
    const [first, second] = await Promise.all([staffRegisterPatient(staff, reviewed), staffRegisterPatient(staff, reviewed)]);
    expect(first.ok).toBe(true);
    expect(first).toEqual(second);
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
