import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "fs";
import path from "path";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn };
});
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));

import { createClient } from "@supabase/supabase-js";
import { isLocalCareqCleanSupabase } from "@/lib/supabase/public-env";
import { requestEmailVerification, confirmEmailVerification } from "@/lib/patient/verification";
import { registerPatientWithEmailProof } from "@/lib/patient/register";
import { findLatestMailpitMessageTo, readMailpitMessage } from "@/lib/email/mailpit";
import { bookAppointment } from "@/lib/appointments/booking";

const ROOT = path.resolve(__dirname, "..");
function loadEnvFile(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
}
loadEnvFile(path.join(ROOT, ".env.local"));

const run =
  isLocalCareqCleanSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
  Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

function extractCode(text: string | undefined): string | null {
  if (!text) return null;
  return text.match(/\b(\d{6})\b/)?.[1] ?? null;
}

describe("CF-04D Mailpit OTP → book (local)", () => {
  beforeAll(() => {
    if (!run) console.warn("Skipping OTP→book — local careq_clean required");
  });

  it.skipIf(!run)("verify email via Mailpit then book without second OTP", async () => {
    const email = `otp.book.${Date.now()}@careq.local`;
    const req = await requestEmailVerification(email);
    expect(req.ok).toBe(true);

    const msgMeta = await findLatestMailpitMessageTo(email);
    expect(msgMeta).toBeTruthy();
    const full = await readMailpitMessage(msgMeta!.ID);
    const code = extractCode(full?.Text ?? full?.HTML);
    expect(code).toBeTruthy();

    await new Promise((r) => setTimeout(r, 400));
    const confirmed = await confirmEmailVerification(email, code!);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;

    const registered = await registerPatientWithEmailProof(confirmed.proofToken, {
      firstName: "Otp",
      lastName: `Booker ${email.split("@")[0]}`,
      dateOfBirth: "1993-08-08",
    });
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;
    // Registration already issued a portal session token — no second OTP.
    expect(registered.sessionToken.length).toBeGreaterThan(10);

    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } }
    );
    const { data: svc } = await db.from("clinic_services").select("id").eq("code", "GEN").single();
    const now = new Date();
    const manila = new Date(now.getTime() + 8 * 3600_000);
    const day = manila.getUTCDate() + 16;
    let start = Date.UTC(manila.getUTCFullYear(), manila.getUTCMonth(), day, 1, 0, 0);
    if (new Date(start).getUTCDay() === 0) start += 86400_000;
    const starts = new Date(start).toISOString();
    const ends = new Date(start + 3600_000).toISOString();
    const { data: existing } = await db
      .from("clinic_capacity_slots")
      .select("id")
      .eq("service_id", svc!.id)
      .eq("slot_starts_at", starts)
      .maybeSingle();
    let slotId = existing?.id as string | undefined;
    if (slotId) {
      await db
        .from("clinic_capacity_slots")
        .update({ capacity_total: 4, capacity_reserved: 0 })
        .eq("id", slotId);
    } else {
      const { data: slot, error: slotErr } = await db
        .from("clinic_capacity_slots")
        .insert({
          service_id: svc!.id,
          slot_starts_at: starts,
          slot_ends_at: ends,
          capacity_total: 4,
          capacity_reserved: 0,
        })
        .select("id")
        .single();
      if (slotErr || !slot) throw slotErr ?? new Error("slot insert failed");
      slotId = slot.id;
    }

    const booked = await bookAppointment({
      patientId: registered.patientId,
      slotId: slotId!,
      serviceId: svc!.id,
      idempotencyKey: `otp-book-${registered.patientId}`,
    });
    expect(booked.ok).toBe(true);

    const { count } = await db
      .from("visits")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", registered.patientId);
    expect(count ?? 0).toBe(0);
  }, 60_000);
});
