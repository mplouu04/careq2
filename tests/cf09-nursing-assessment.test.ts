import { describe, it, expect, beforeAll } from "vitest";
import fs from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isLocalCareqCleanSupabase } from "@/lib/supabase/public-env";
import { confirmArrival } from "@/lib/visits/arrival";
import { getAssessment, writeAssessment, type AssessmentFields } from "@/lib/visits/assessment";
import { getPublicDisplayPayload } from "@/lib/visits/public-display";
import { listStaffQueueToday } from "@/lib/visits/queue-board";
import { listDoctorQueueToday } from "@/lib/visits/doctor-queue";
import { getPatientTrackPayload } from "@/lib/visits/tracking";
import type { StaffSession } from "@/lib/auth/staff";

const ROOT = path.resolve(__dirname, "..");
for (const file of [".env.local", ".env.local.staff"]) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
}

const run =
  isLocalCareqCleanSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
  Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

const CLINICAL_KEYS =
  /chief_complaint|bp_systolic|temperature_c|heart_rate|spo2|weight_kg|height_cm|allergies|observations/;

function db(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function staff(id: string, role: StaffSession["staff"]["role"]): StaffSession {
  return {
    userId: `auth-${id}`,
    staff: { id, first_name: "Test", last_name: role, email: `${id}@careq.local`, role, is_active: true },
  };
}

const RECEPTION = staff("00000000-0000-4000-8000-0000000000a2", "receptionist");
const NURSE = staff("00000000-0000-4000-8000-0000000000a3", "nurse");
const DOCTOR = staff("00000000-0000-4000-8000-0000000000a4", "doctor");
let NURSE2: StaffSession;
let DOCTOR2: StaffSession;
let ADMIN: StaffSession;
let serviceId = "";

const FIELDS: AssessmentFields = {
  chief_complaint: "Cough for three days",
  bp_systolic_mmhg: "120",
  bp_diastolic_mmhg: "80",
  temperature_c: "37.8",
  heart_rate_bpm: null,
  respiratory_rate_per_min: null,
  spo2_percent: "97",
  weight_kg: "70",
  height_cm: null,
  allergies_status: "not_asked",
  allergies_text: null,
  observations: null,
};

async function ensureStaff(client: SupabaseClient, email: string, role: "nurse" | "doctor") {
  const { data, error } = await client
    .from("staff_profiles")
    .upsert({ email, role, first_name: "Second", last_name: role, is_active: true }, { onConflict: "email" })
    .select("id")
    .single();
  if (error) throw error;
  return staff(data.id, role);
}

/** Walk-in arrival, then waiting -> called -> with_nurse by the seeded nurse. */
async function visitWithNurse(
  client: SupabaseClient, label: string, upTo: "waiting" | "called" | "with_nurse" = "with_nurse", service = serviceId
) {
  const patientId = crypto.randomUUID();
  const { error } = await client.from("patients").insert({
    id: patientId,
    first_name: "Assess",
    last_name: label,
    date_of_birth: "1990-01-01",
    sex: "X",
  });
  if (error) throw error;
  const arrived = await confirmArrival({ staff: RECEPTION, patientId, serviceId: service, idempotencyKey: `cf09-${patientId}` });
  if (!arrived.ok) throw new Error(arrived.error);
  const steps: Array<[string, string]> = upTo === "waiting" ? [] : [["waiting", "called"]];
  if (upTo === "with_nurse") steps.push(["called", "with_nurse"]);
  for (const [from, to] of steps) {
    const { data, error: tErr } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: arrived.ticketId,
      p_expected_status: from,
      p_next_status: to,
      p_staff_id: NURSE.staff.id,
    });
    if (tErr || data !== true) throw new Error(tErr?.message ?? "transition failed");
  }
  return arrived;
}

async function ticketStatus(client: SupabaseClient, ticketId: string) {
  const { data } = await client.from("queue_tickets").select("status").eq("id", ticketId).single();
  return data?.status as string;
}

describe("CF-09 nursing assessment (local integration)", () => {
  beforeAll(async () => {
    if (!run) return;
    const client = db();
    const { data: svc } = await client.from("clinic_services").select("id").eq("code", "GEN").single();
    serviceId = svc!.id;
    const { data: admin } = await client.from("staff_profiles").select("id").eq("role", "admin").limit(1).single();
    ADMIN = staff(admin!.id, "admin");
    NURSE2 = await ensureStaff(client, "fictional.nurse2.cf09@careq.local", "nurse");
    DOCTOR2 = await ensureStaff(client, "fictional.doctor2.cf09@careq.local", "doctor");
  });

  it.skipIf(!run)("doctor call-next skips a ticket assigned to another doctor", async () => {
    const client = db();
    const tag = crypto.randomUUID();
    const { data: service, error } = await client.from("clinic_services")
      .insert({ code: `test-${tag}`, name: `Fictional assignment ${tag}`, default_duration_minutes: 15 })
      .select("id")
      .single();
    if (error) throw error;
    const assigned = await visitWithNurse(client, "AssignedToAnotherDoctor", "waiting", service.id);
    const eligible = await visitWithNurse(client, "EligibleForDoctor", "waiting", service.id);
    const assignment = await client.from("visits")
      .update({ assigned_doctor_staff_id: DOCTOR2.staff.id }).eq("id", assigned.visitId);
    expect(assignment.error).toBeNull();
    const queue = await listDoctorQueueToday(DOCTOR.staff.id);
    expect(queue.some((row) => row.visitId === assigned.visitId)).toBe(false);
    expect(queue.some((row) => row.visitId === eligible.visitId)).toBe(true);
    const claimed = await client.rpc("call_next_waiting_ticket", {
      p_staff_id: DOCTOR.staff.id,
      p_service_id: service.id,
    });
    expect(claimed.error).toBeNull();
    expect(claimed.data).toBe(eligible.ticketId);
    expect(await ticketStatus(client, assigned.ticketId)).toBe("waiting");
  });

  it.skipIf(!run)("draft keeps the ticket with the nurse; blanks stay NULL; BMI needs both", async () => {
    const client = db();
    const v = await visitWithNurse(client, "Draft");
    const saved = await writeAssessment(NURSE, v.visitId, "draft", FIELDS);
    expect(saved.ok).toBe(true);
    expect(await ticketStatus(client, v.ticketId)).toBe("with_nurse");

    const got = await getAssessment(NURSE, v.visitId);
    expect(got.ok).toBe(true);
    if (!got.ok || !got.data.assessment) throw new Error("Expected a saved draft");
    const a = got.data.assessment;
    expect(a.status).toBe("draft");
    expect(a.heart_rate_bpm).toBeNull();
    expect(a.height_cm).toBeNull();
    expect(a.bmi).toBeNull();
    expect(a.allergies_status).toBe("not_asked");
  });

  it.skipIf(!run)("complete is atomic: snapshot + ready_for_doctor; doctor can read; repeat is refused", async () => {
    const client = db();
    const v = await visitWithNurse(client, "Complete");
    const missing = await writeAssessment(NURSE, v.visitId, "complete", { ...FIELDS, chief_complaint: null });
    expect(missing.ok).toBe(false);
    expect(await ticketStatus(client, v.ticketId)).toBe("with_nurse");

    const done = await writeAssessment(NURSE, v.visitId, "complete", { ...FIELDS, height_cm: "175" });
    expect(done.ok).toBe(true);
    expect(await ticketStatus(client, v.ticketId)).toBe("ready_for_doctor");

    const got = await getAssessment(DOCTOR, v.visitId);
    expect(got.ok).toBe(true);
    if (!got.ok) throw new Error(got.error);
    const payload = got.data;
    expect(payload.can_edit).toBe(false);
    expect(payload.assessment!.status).toBe("completed");
    expect(Number(payload.assessment!.bmi)).toBeCloseTo(22.9, 1);
    expect(payload.assessment!.completed_snapshot!.chief_complaint).toBe("Cough for three days");

    const again = await writeAssessment(NURSE, v.visitId, "complete", FIELDS);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.status).toBe(409);

    const { data: audits } = await client
      .from("audit_events")
      .select("action")
      .eq("entity_table", "nursing_assessments")
      .eq("entity_id", payload.assessment!.id);
    const actions = (audits ?? []).map((r) => r.action);
    expect(actions).toContain("nursing_assessment_completed");
    expect(actions).toContain("nursing_assessment_viewed");
  });

  it.skipIf(!run)("no assessment write unless the ticket is with the nurse", async () => {
    const client = db();
    const v = await visitWithNurse(client, "Called", "called");
    const res = await writeAssessment(NURSE, v.visitId, "draft", FIELDS);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(409);
    expect(await ticketStatus(client, v.ticketId)).toBe("called");
  });

  it.skipIf(!run)("receptionist, admin, other nurse (edit) and other doctor after consult are refused", async () => {
    const client = db();
    const v = await visitWithNurse(client, "Access");
    for (const s of [RECEPTION, ADMIN]) {
      const r = await getAssessment(s, v.visitId);
      expect(r.ok).toBe(false);
      const w = await writeAssessment(s, v.visitId, "draft", FIELDS);
      expect(w.ok).toBe(false);
    }
    const otherEdit = await writeAssessment(NURSE2, v.visitId, "draft", FIELDS);
    expect(otherEdit.ok).toBe(false);
    if (!otherEdit.ok) expect(otherEdit.status).toBe(403);
    // Doctors cannot see a draft before the handoff.
    expect((await getAssessment(DOCTOR, v.visitId)).ok).toBe(false);
    // Doctors never write.
    expect((await writeAssessment(DOCTOR, v.visitId, "draft", FIELDS)).ok).toBe(false);

    expect((await writeAssessment(NURSE, v.visitId, "complete", FIELDS)).ok).toBe(true);
    const { error } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: v.ticketId,
      p_expected_status: "ready_for_doctor",
      p_next_status: "with_doctor",
      p_staff_id: DOCTOR.staff.id,
    });
    expect(error).toBeNull();
    // Consulting doctor set: only that doctor may read.
    expect((await getAssessment(DOCTOR, v.visitId)).ok).toBe(true);
    expect((await getAssessment(DOCTOR2, v.visitId)).ok).toBe(false);
  });

  it.skipIf(!run)("nurse cannot hand off with_nurse -> with_doctor or ready_for_doctor directly", async () => {
    const client = db();
    const v = await visitWithNurse(client, "Shortcut");
    for (const next of ["with_doctor", "ready_for_doctor"]) {
      const { error } = await client.rpc("transition_queue_ticket", {
        p_ticket_id: v.ticketId,
        p_expected_status: "with_nurse",
        p_next_status: next,
        p_staff_id: NURSE.staff.id,
      });
      expect(error?.message ?? "").toMatch(/forbidden/i);
    }
    expect(await ticketStatus(client, v.ticketId)).toBe("with_nurse");
  });

  it.skipIf(!run)("CF-10: nurse cannot complete a visit from any status", async () => {
    const client = db();
    const called = await visitWithNurse(client, "NoCompleteCalled", "called");
    const withNurse = await visitWithNurse(client, "NoCompleteNurse");
    const ready = await visitWithNurse(client, "NoCompleteReady");
    const withDoctor = await visitWithNurse(client, "NoCompleteDoctor", "called");
    expect((await writeAssessment(NURSE, ready.visitId, "complete", FIELDS)).ok).toBe(true);
    const consult = await client.rpc("transition_queue_ticket", {
      p_ticket_id: withDoctor.ticketId,
      p_expected_status: "called",
      p_next_status: "with_doctor",
      p_staff_id: DOCTOR.staff.id,
    });
    expect(consult.error).toBeNull();
    expect(consult.data).toBe(true);
    const doctorQueue = await listDoctorQueueToday(DOCTOR.staff.id);
    const otherQueue = await listDoctorQueueToday(DOCTOR2.staff.id);
    expect(doctorQueue.find((row) => row.visitId === ready.visitId)?.assessmentAvailable).toBe(true);
    expect(doctorQueue.some((row) => row.visitId === withDoctor.visitId)).toBe(true);
    expect(otherQueue.some((row) => row.visitId === withDoctor.visitId)).toBe(false);
    expect((await getAssessment(DOCTOR2, withDoctor.visitId)).ok).toBe(false);
    const otherDoctor = await client.rpc("transition_queue_ticket", {
      p_ticket_id: withDoctor.ticketId,
      p_expected_status: "with_doctor",
      p_next_status: "completed",
      p_staff_id: DOCTOR2.staff.id,
    });
    expect(otherDoctor.error?.message).toMatch(/doctor_assignment_mismatch/);
    for (const [v, from] of [
      [called, "called"],
      [withNurse, "with_nurse"],
      [ready, "ready_for_doctor"],
      [withDoctor, "with_doctor"],
    ] as const) {
      const { error } = await client.rpc("transition_queue_ticket", {
        p_ticket_id: v.ticketId,
        p_expected_status: from,
        p_next_status: "completed",
        p_staff_id: NURSE.staff.id,
      });
      expect(error?.message ?? "").toMatch(/queue_transition_forbidden/);
      expect(await ticketStatus(client, v.ticketId)).toBe(from);
    }
    const completed = await client.rpc("transition_queue_ticket", {
      p_ticket_id: withDoctor.ticketId,
      p_expected_status: "with_doctor",
      p_next_status: "completed",
      p_staff_id: DOCTOR.staff.id,
    });
    expect(completed.error).toBeNull();
    expect(completed.data).toBe(true);
    expect(await ticketStatus(client, withDoctor.ticketId)).toBe("completed");
    const { data: visit, error: visitError } = await client.from("visits")
      .select("patient_id").eq("id", withDoctor.visitId).single();
    if (visitError) throw visitError;
    const tracking = await getPatientTrackPayload(visit.patient_id);
    expect(tracking?.ticketCode).toBe(withDoctor.ticketCode);
    expect(tracking?.completed).toBe(true);
  });

  it.skipIf(!run)("correction needs a reason, keeps the original snapshot, and is audited", async () => {
    const client = db();
    const v = await visitWithNurse(client, "Correct");
    expect((await writeAssessment(NURSE, v.visitId, "complete", FIELDS)).ok).toBe(true);

    const noReason = await writeAssessment(NURSE, v.visitId, "correct", FIELDS, " ");
    expect(noReason.ok).toBe(false);
    if (!noReason.ok) expect(noReason.status).toBe(422);
    expect((await writeAssessment(NURSE2, v.visitId, "correct", FIELDS, "typo")).ok).toBe(false);

    const fixed = await writeAssessment(NURSE, v.visitId, "correct", { ...FIELDS, temperature_c: "38.1" }, "Re-measured");
    expect(fixed.ok).toBe(true);

    const got = await getAssessment(NURSE, v.visitId);
    if (!got.ok || !got.data.assessment) throw new Error("Expected a corrected assessment");
    const a = got.data.assessment;
    expect(Number(a.temperature_c)).toBe(38.1);
    expect(Number(a.completed_snapshot!.temperature_c)).toBe(37.8);
    expect(a.correction_count).toBe(1);
    expect(a.last_correction_reason).toBe("Re-measured");

    const { data: audit } = await client
      .from("audit_events")
      .select("before_data, after_data")
      .eq("entity_id", a.id)
      .eq("action", "nursing_assessment_corrected")
      .single();
    expect(Number((audit!.before_data as { temperature_c: number }).temperature_c)).toBe(37.8);
  });

  it.skipIf(!run)("clinical data never reaches the public display, staff queue rows, or the raw table", async () => {
    const client = db();
    const v = await visitWithNurse(client, "Privacy");
    expect((await writeAssessment(NURSE, v.visitId, "complete", FIELDS)).ok).toBe(true);
    expect(JSON.stringify(await getPublicDisplayPayload())).not.toMatch(CLINICAL_KEYS);
    expect(JSON.stringify(await listStaffQueueToday())).not.toMatch(CLINICAL_KEYS);

    const { error } = await client.from("nursing_assessments").select("id").limit(1);
    expect(error).not.toBeNull();
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false },
    });
    const { error: anonRpc } = await anon.rpc("get_nursing_assessment", {
      p_staff_id: NURSE.staff.id,
      p_visit_id: v.visitId,
    });
    expect(anonRpc).not.toBeNull();
  });

  it("tracking and public display code never read nursing_assessments (static)", () => {
    for (const f of ["lib/visits/tracking.ts", "lib/visits/public-display.ts", "lib/visits/queue-board.ts"]) {
      expect(fs.readFileSync(path.join(ROOT, f), "utf8")).not.toMatch(/nursing_assessment/);
    }
  });
});
