import { describe, it, expect, beforeAll } from "vitest";
import fs from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { disposableDatabaseRequested } from "./disposable-database";
import { confirmArrival, signalPatientArrival } from "@/lib/visits/arrival";
import { bookAppointment } from "@/lib/appointments/booking";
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
  disposableDatabaseRequested &&
  Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

function db(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

function reception(): StaffSession {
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

function nurse(): StaffSession {
  return {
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
}

function doctor(): StaffSession {
  return {
    userId: "auth-doctor",
    staff: {
      id: "00000000-0000-4000-8000-0000000000a4",
      first_name: "Drew",
      last_name: "Doctor",
      email: "fictional.doctor@careq.local",
      role: "doctor",
      is_active: true,
    },
  };
}

async function createPatient(client: SupabaseClient, label: string) {
  const id = crypto.randomUUID();
  const { error } = await client.from("patients").insert({
    id,
    first_name: "Visit",
    last_name: label,
    date_of_birth: "1991-04-02",
    sex: "X",
    phone_e164: `+63919${id.replace(/-/g, "").slice(0, 8)}`,
  });
  if (error) throw error;
  return id;
}

function manilaSlot(daysAhead: number, hour = 9) {
  const now = new Date();
  const manila = new Date(now.getTime() + 8 * 3600_000);
  let cursor = Date.UTC(
    manila.getUTCFullYear(),
    manila.getUTCMonth(),
    manila.getUTCDate() + daysAhead,
    12
  );
  for (let i = 0; i < 8; i++) {
    const p = new Date(cursor);
    if (p.getUTCDay() !== 0) {
      const start = Date.UTC(p.getUTCFullYear(), p.getUTCMonth(), p.getUTCDate(), hour - 8);
      return {
        start: new Date(start).toISOString(),
        end: new Date(start + 3600_000).toISOString(),
      };
    }
    cursor += 86400_000;
  }
  throw new Error("no weekday");
}

describe("CF-04D arrival visits queue (local integration)", () => {
  beforeAll(() => {
    if (!run) console.warn("Skipping CF-04D — local careq_clean required");
  });

  it.skipIf(!run)("patient signal does not create visit or ticket", async () => {
    const client = db();
    const patientId = await createPatient(client, "Sig");
    const signal = await signalPatientArrival({ patientId });
    expect(signal.ok).toBe(true);
    const repeat = await signalPatientArrival({ patientId });
    expect(repeat.ok && signal.ok && repeat.signalId === signal.signalId).toBe(true);

    const { count: visits } = await client
      .from("visits")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", patientId);
    const { data: visitIds } = await client.from("visits").select("id").eq("patient_id", patientId);
    const { count: tickets } = await client
      .from("queue_tickets")
      .select("id", { count: "exact", head: true })
      .in(
        "visit_id",
        (visitIds ?? []).map((v) => v.id).concat(["00000000-0000-0000-0000-000000000000"])
      );
    expect(visits ?? 0).toBe(0);
    expect(tickets ?? 0).toBe(0);
  });

  it.skipIf(!run)("walk-in arrival issues ticket; nurse cannot confirm", async () => {
    const client = db();
    const { data: svc } = await client.from("clinic_services").select("id").eq("code", "GEN").single();
    const patientId = await createPatient(client, "Walk");
    const denied = await confirmArrival({
      staff: nurse(),
      patientId,
      serviceId: svc!.id,
      idempotencyKey: `deny-${patientId}`,
    });
    expect(denied.ok).toBe(false);

    const ok = await confirmArrival({
      staff: reception(),
      patientId,
      serviceId: svc!.id,
      idempotencyKey: `walk-${patientId}`,
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;

    const again = await confirmArrival({
      staff: reception(),
      patientId,
      serviceId: svc!.id,
      idempotencyKey: `walk-${patientId}`,
    });
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.ticketId).toBe(ok.ticketId);
  });

  it.skipIf(!run)("appointment arrival + clinical flow records consulting doctor", async () => {
    const client = db();
    const { data: svc } = await client.from("clinic_services").select("id").eq("code", "GEN").single();
    const { start, end } = manilaSlot(14, 9);
    const { data: existingSlot } = await client
      .from("clinic_capacity_slots")
      .select("id")
      .eq("service_id", svc!.id)
      .eq("slot_starts_at", start)
      .maybeSingle();
    let slotId = existingSlot?.id as string | undefined;
    if (slotId) {
      await client
        .from("clinic_capacity_slots")
        .update({ capacity_total: 3, capacity_reserved: 0 })
        .eq("id", slotId);
    } else {
      const { data: slot, error: slotErr } = await client
        .from("clinic_capacity_slots")
        .insert({
          service_id: svc!.id,
          slot_starts_at: start,
          slot_ends_at: end,
          capacity_total: 3,
          capacity_reserved: 0,
        })
        .select("id")
        .single();
      if (slotErr || !slot) throw slotErr ?? new Error("slot insert failed");
      slotId = slot.id;
    }
    const patientId = await createPatient(client, "Flow");
    const booked = await bookAppointment({
      patientId,
      slotId: slotId!,
      serviceId: svc!.id,
      idempotencyKey: `flow-book-${patientId}`,
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    const arrived = await confirmArrival({
      staff: reception(),
      patientId,
      appointmentId: booked.appointmentId,
      idempotencyKey: `flow-arr-${patientId}`,
    });
    expect(arrived.ok).toBe(true);
    if (!arrived.ok) return;

    const { data: appt } = await client
      .from("appointments")
      .select("status, arrived_at")
      .eq("id", booked.appointmentId)
      .single();
    expect(appt?.status).toBe("arrived");
    expect(appt?.arrived_at).toBeTruthy();

    // waiting -> called (nurse)
    let { data: tOk, error: tErr } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: arrived.ticketId,
      p_expected_status: "waiting",
      p_next_status: "called",
      p_staff_id: nurse().staff.id,
    });
    expect(tErr).toBeNull();
    expect(tOk).toBe(true);

    // called -> with_doctor (doctor) records consulting doctor
    ({ data: tOk, error: tErr } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: arrived.ticketId,
      p_expected_status: "called",
      p_next_status: "with_doctor",
      p_staff_id: doctor().staff.id,
    }));
    expect(tErr).toBeNull();
    expect(tOk).toBe(true);

    ({ data: tOk, error: tErr } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: arrived.ticketId,
      p_expected_status: "with_doctor",
      p_next_status: "completed",
      p_staff_id: doctor().staff.id,
    }));
    expect(tErr).toBeNull();
    expect(tOk).toBe(true);

    const { data: visit } = await client
      .from("visits")
      .select("status, consulting_doctor_staff_id")
      .eq("id", arrived.visitId)
      .single();
    expect(visit?.status).toBe("completed");
    expect(visit?.consulting_doctor_staff_id).toBe(doctor().staff.id);

    const { data: doneAppt } = await client
      .from("appointments")
      .select("status")
      .eq("id", booked.appointmentId)
      .single();
    expect(doneAppt?.status).toBe("completed");

    const { data: prev } = await client.rpc("previous_consulting_doctor", {
      p_patient_id: patientId,
    });
    expect(prev).toBe(doctor().staff.id);

    // Preference follow-up booking against verified previous doctor
    const { start: s2, end: e2 } = manilaSlot(15, 10);
    const followUpWindow = {
      doctor_staff_id: doctor().staff.id,
      service_id: svc!.id,
      starts_at: s2,
      ends_at: e2,
      capacity_override: 2,
      is_active: true,
    };
    const currentWindow = await client.from("doctor_availability").select("id").match(followUpWindow).limit(1).maybeSingle();
    if (currentWindow.error) throw currentWindow.error;
    if (!currentWindow.data) {
      const inserted = await client.from("doctor_availability").insert(followUpWindow);
      expect(inserted.error).toBeNull();
    }
    const { data: existing2 } = await client
      .from("clinic_capacity_slots")
      .select("id")
      .eq("service_id", svc!.id)
      .eq("slot_starts_at", s2)
      .maybeSingle();
    let slot2Id = existing2?.id as string | undefined;
    if (slot2Id) {
      await client
        .from("clinic_capacity_slots")
        .update({ capacity_total: 2, capacity_reserved: 0 })
        .eq("id", slot2Id);
      await client
        .from("appointments")
        .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
        .eq("capacity_slot_id", slot2Id)
        .not("status", "in", "(cancelled,no_show)");
    } else {
      const { data: slot2, error: s2err } = await client
        .from("clinic_capacity_slots")
        .insert({
          service_id: svc!.id,
          slot_starts_at: s2,
          slot_ends_at: e2,
          capacity_total: 2,
          capacity_reserved: 0,
        })
        .select("id")
        .single();
      if (s2err || !slot2) throw s2err ?? new Error("slot2 failed");
      slot2Id = slot2.id;
    }
    const follow = await bookAppointment({
      patientId,
      slotId: slot2Id!,
      serviceId: svc!.id,
      followUpFromDoctorStaffId: doctor().staff.id,
      idempotencyKey: `follow-${patientId}`,
    });
    expect(follow.ok).toBe(true);
    if (!follow.ok) return;

    // Preference is not a clinical assignment: arrival leaves assigned doctor empty,
    // and a different active doctor may take the consultation.
    const { data: followAppt } = await client
      .from("appointments")
      .select("preferred_doctor_staff_id")
      .eq("id", follow.appointmentId)
      .single();
    expect(followAppt?.preferred_doctor_staff_id).toBe(doctor().staff.id);
    const otherDoctorId = "00000000-0000-4000-8000-0000000000b4";
    await client.from("staff_profiles").upsert({
      id: otherDoctorId,
      role: "doctor",
      first_name: "Other",
      last_name: "Doctor",
      email: "fictional.doctor2@careq.local",
      is_active: true,
    });
    const followArrival = await confirmArrival({
      staff: reception(),
      patientId,
      appointmentId: follow.appointmentId,
      idempotencyKey: `follow-arr-${patientId}`,
    });
    expect(followArrival.ok).toBe(true);
    if (!followArrival.ok) return;
    const { data: followVisit } = await client
      .from("visits")
      .select("assigned_doctor_staff_id")
      .eq("id", followArrival.visitId)
      .single();
    expect(followVisit?.assigned_doctor_staff_id).toBeNull();
    ({ data: tOk, error: tErr } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: followArrival.ticketId,
      p_expected_status: "waiting",
      p_next_status: "called",
      p_staff_id: nurse().staff.id,
    }));
    expect(tErr).toBeNull();
    ({ data: tOk, error: tErr } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: followArrival.ticketId,
      p_expected_status: "called",
      p_next_status: "with_doctor",
      p_staff_id: otherDoctorId,
    }));
    expect(tErr).toBeNull();
    expect(tOk).toBe(true);

    const badFollow = await bookAppointment({
      patientId,
      slotId: slot2Id!,
      serviceId: svc!.id,
      followUpFromDoctorStaffId: "00000000-0000-4000-8000-0000000000a1",
      idempotencyKey: `badfollow-${patientId}`,
    });
    expect(badFollow.ok).toBe(false);
  });

  it.skipIf(!run)("concurrent arrival confirmation + call_next claim", async () => {
    const a = db();
    const b = db();
    const { data: svc } = await a.from("clinic_services").select("id").eq("code", "GEN").single();
    const p1 = await createPatient(a, "CArr1");
    const p2 = await createPatient(a, "CArr2");

    const [r1, r2] = await Promise.all([
      a.rpc("confirm_patient_arrival", {
        p_staff_id: reception().staff.id,
        p_patient_id: p1,
        p_service_id: svc!.id,
        p_idempotency_key: `carr-${p1}`,
      }),
      b.rpc("confirm_patient_arrival", {
        p_staff_id: reception().staff.id,
        p_patient_id: p2,
        p_service_id: svc!.id,
        p_idempotency_key: `carr-${p2}`,
      }),
    ]);
    expect(r1.error).toBeNull();
    expect(r2.error).toBeNull();

    // Duplicate confirm same patient concurrent — one active visit
    const p3 = await createPatient(a, "CDup");
    const [d1, d2] = await Promise.all([
      a.rpc("confirm_patient_arrival", {
        p_staff_id: reception().staff.id,
        p_patient_id: p3,
        p_service_id: svc!.id,
        p_idempotency_key: `dup-a-${p3}`,
      }),
      b.rpc("confirm_patient_arrival", {
        p_staff_id: reception().staff.id,
        p_patient_id: p3,
        p_service_id: svc!.id,
        p_idempotency_key: `dup-b-${p3}`,
      }),
    ]);
    const okDup = [d1, d2].filter((r) => !r.error && r.data);
    expect(okDup.length).toBeGreaterThanOrEqual(1);
    const { count } = await a
      .from("visits")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", p3)
      .in("status", ["arrived", "queued", "called", "in_service"]);
    expect(count).toBe(1);

    const ticketIds: string[] = [];
    for (const row of [r1.data, r2.data]) {
      const first = Array.isArray(row) ? row[0] : row;
      if (first?.out_ticket_id) ticketIds.push(first.out_ticket_id);
    }

    const [c1, c2] = await Promise.all([
      a.rpc("call_next_waiting_ticket", { p_staff_id: nurse().staff.id }),
      b.rpc("call_next_waiting_ticket", { p_staff_id: doctor().staff.id }),
    ]);
    const called = [c1.data, c2.data].filter(Boolean);
    expect(new Set(called).size).toBe(called.length);
    expect(called.length).toBeGreaterThanOrEqual(1);
  });

  it.skipIf(!run)("invalid and unauthorized transitions rejected", async () => {
    const client = db();
    const { data: svc } = await client.from("clinic_services").select("id").eq("code", "GEN").single();
    const patientId = await createPatient(client, "BadTx");
    const arrived = await confirmArrival({
      staff: reception(),
      patientId,
      serviceId: svc!.id,
      idempotencyKey: `badtx-${patientId}`,
    });
    expect(arrived.ok).toBe(true);
    if (!arrived.ok) return;

    const { error: adminErr } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: arrived.ticketId,
      p_expected_status: "waiting",
      p_next_status: "called",
      p_staff_id: "00000000-0000-4000-8000-0000000000a1",
    });
    expect(adminErr?.message ?? "").toMatch(/forbidden|staff_inactive/i);

    const { error: bad } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: arrived.ticketId,
      p_expected_status: "waiting",
      p_next_status: "with_doctor",
      p_staff_id: nurse().staff.id,
    });
    expect(bad?.message ?? "").toMatch(/forbidden/i);
  });

  it("legacy DashboardQueue removed; staff queue uses CF-03 APIs", () => {
    expect(fs.existsSync(path.join(ROOT, "components/staff/DashboardQueue.tsx"))).toBe(false);
    const board = fs.readFileSync(path.join(ROOT, "components/staff/StaffQueueBoard.tsx"), "utf8");
    expect(board).toMatch(/\/api\/queue\/staff/);
    const arrival = fs.readFileSync(path.join(ROOT, "lib/visits/arrival.ts"), "utf8");
    expect(arrival).toMatch(/confirm_patient_arrival/);
    expect(arrival).not.toMatch(/checkins/);
  });
});
