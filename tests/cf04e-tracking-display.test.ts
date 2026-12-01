import { describe, it, expect, beforeAll } from "vitest";
import fs from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isLocalCareqCleanSupabase } from "@/lib/supabase/public-env";
import { confirmArrival } from "@/lib/visits/arrival";
import { countPatientsAhead, getPatientTrackPayload } from "@/lib/visits/tracking";
import { listStaffQueueToday } from "@/lib/visits/queue-board";
import {
  assertPublicPayloadSafe,
  getPublicDisplayPayload,
  PUBLIC_DISPLAY_FIELDS,
} from "@/lib/visits/public-display";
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

function db(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

function reception(): StaffSession {
  return {
    userId: "r",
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

async function createPatient(client: SupabaseClient, label: string) {
  const id = crypto.randomUUID();
  await client.from("patients").insert({
    id,
    first_name: "Track",
    last_name: label,
    date_of_birth: "1988-01-01",
    sex: "X",
    phone_e164: `+63916${id.replace(/-/g, "").slice(0, 8)}`,
  });
  return id;
}

describe("CF-04E tracking and display", () => {
  beforeAll(() => {
    if (!run) console.warn("Skipping CF-04E — local careq_clean required");
  });

  it("public display allowlist and source have no patient PII fields", () => {
    const src = fs.readFileSync(path.join(ROOT, "lib/visits/public-display.ts"), "utf8");
    const selectSrc = src.slice(0, src.indexOf("assertPublicPayloadSafe"));
    expect(selectSrc).toMatch(/public_queue_display/);
    expect(selectSrc).toMatch(
      /\.select\("ticket_code, status, destination, sequence_no, called_at"\)/
    );
    expect(PUBLIC_DISPLAY_FIELDS).toEqual(
      expect.arrayContaining(["ticketCode", "status", "destination"])
    );
    expect(selectSrc).not.toMatch(/first_name|phone_e164|date_of_birth/);
  });

  it("bounded poll hook prevents overlapping in-flight requests", () => {
    const src = fs.readFileSync(path.join(ROOT, "lib/hooks/useBoundedPoll.ts"), "utf8");
    expect(src).toMatch(/inFlight/);
    expect(src).toMatch(/AbortController/);
    expect(src).toMatch(/visibilitychange/);
    expect(src).toMatch(/generationRef/);
  });

  it.skipIf(!run)("public display payload is safe and omits private keys", async () => {
    const payload = await getPublicDisplayPayload();
    expect(assertPublicPayloadSafe(payload)).toBe(true);
    const text = JSON.stringify(payload);
    expect(text).not.toMatch(/phone|email|date_of_birth|patient_id|appointment_id/i);
    for (const t of [...payload.called, ...payload.waiting, ...payload.recent]) {
      expect(Object.keys(t).sort()).toEqual([...PUBLIC_DISPLAY_FIELDS].sort());
      expect(["waiting", "called", "with_nurse", "ready_for_doctor", "with_doctor"]).toContain(
        t.status
      );
    }
  });

  it.skipIf(!run)("public display publishes active physical rooms and omits retired calls", async () => {
    const client = db();
    const { data: service, error: serviceError } = await client.from("clinic_services").select("id").eq("code", "GEN").single();
    if (serviceError) throw serviceError;
    const patientId = await createPatient(client, "Room display fixture");
    const arrival = await confirmArrival({ staff: reception(), patientId, serviceId: service.id, idempotencyKey: `room-display-${patientId}` });
    if (!arrival.ok) throw new Error(arrival.error);
    const tag = patientId.slice(0, 8);
    const roomName = `Display test room ${tag}`;
    const { data: room, error: roomError } = await client.from("rooms")
      .insert({ room_code: `test-${tag}`, display_name: roomName }).select("id").single();
    if (roomError) throw roomError;
    const findTicket = async () => {
      const payload = await getPublicDisplayPayload();
      return [...payload.called, ...payload.waiting].find((row) => row.ticketCode === arrival.ticketCode);
    };
    const waiting = await client.from("public_queue_display").select("destination")
      .eq("ticket_code", arrival.ticketCode).single();
    expect(waiting.error).toBeNull();
    expect(waiting.data?.destination).toBeNull();
    const call = await client.rpc("transition_queue_ticket", {
      p_ticket_id: arrival.ticketId,
      p_expected_status: "waiting",
      p_next_status: "called",
      p_staff_id: reception().staff.id,
      p_room_id: room.id,
    });
    expect(call.error).toBeNull();
    expect((await findTicket())?.destination).toBe(roomName);
    expect(await getPatientTrackPayload(patientId)).toMatchObject({
      ticketCode: arrival.ticketCode, destination: roomName, patientsAhead: null,
    });
    const deactivate = await client.from("rooms").update({ is_active: false }).eq("id", room.id);
    expect(deactivate.error).toBeNull();
    expect((await findTicket())?.destination).toBeNull();
    expect(await getPatientTrackPayload(patientId)).toMatchObject({ destination: null });
    const retire = await client.rpc("transition_queue_ticket", {
      p_ticket_id: arrival.ticketId,
      p_expected_status: "called",
      p_next_status: "no_show",
      p_staff_id: reception().staff.id,
    });
    expect(retire.error).toBeNull();
    expect(await findTicket()).toBeUndefined();
    expect(await getPatientTrackPayload(patientId)).toMatchObject({
      ticketCode: arrival.ticketCode, statusLabel: "Marked as missed", destination: null,
    });
  });

  it("public display view is limited to today's active tickets (static)", () => {
    const sql = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/1009_cf04e_public_display.sql"),
      "utf8"
    );
    expect(sql).toMatch(/q\.clinic_day = \(now\(\) AT TIME ZONE 'Asia\/Manila'\)::DATE/);
    expect(sql).toMatch(/q\.status IN \('waiting', 'called', 'with_nurse', 'with_doctor'\)/);
    const cf09 = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/1015_cf09_nursing_assessments.sql"),
      "utf8"
    );
    expect(cf09).toMatch(
      /q\.status IN \('waiting', 'called', 'with_nurse', 'ready_for_doctor', 'with_doctor'\)/
    );
  });

  it.skipIf(!run)("anonymous cannot select raw queue_tickets", async () => {
    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false } }
    );
    const { data, error } = await anon.from("queue_tickets").select("id").limit(1);
    expect((data ?? []).length).toBe(0);
    // RLS deny or empty — must not return private rows
    if (error) expect(error.message.length).toBeGreaterThan(0);
  });

  it.skipIf(!run)("patients-ahead matches waiting sequence order; track is patient-owned", async () => {
    const client = db();
    const { data: svc } = await client.from("clinic_services").select("id").eq("code", "GEN").single();
    const p1 = await createPatient(client, "A");
    const p2 = await createPatient(client, "B");
    const a1 = await confirmArrival({
      staff: reception(),
      patientId: p1,
      serviceId: svc!.id,
      idempotencyKey: `e5-a-${p1}`,
    });
    const a2 = await confirmArrival({
      staff: reception(),
      patientId: p2,
      serviceId: svc!.id,
      idempotencyKey: `e5-b-${p2}`,
    });
    expect(a1.ok && a2.ok).toBe(true);
    if (!a1.ok || !a2.ok) return;

    const { data: t2 } = await client
      .from("queue_tickets")
      .select("id, sequence_no, clinic_day")
      .eq("id", a2.ticketId)
      .single();

    const ahead = await countPatientsAhead({
      clinicDay: t2!.clinic_day,
      sequenceNo: t2!.sequence_no,
    });
    expect(ahead).toBeGreaterThanOrEqual(1);

    // The clinic-wide waiting order is the patient position shown by this projection.
    const board = await listStaffQueueToday();
    const waitingOrder = board.filter((t) => t.status === "waiting").map((t) => t.ticketId);
    expect(waitingOrder.indexOf(a2.ticketId)).toBe(ahead);

    const mine = await getPatientTrackPayload(p2);
    expect(mine?.ticketCode).toBe(a2.ticketCode);
    expect(mine?.patientsAheadLabel).toBeTruthy();
    if (mine?.patientsAhead === 0) {
      expect(mine.patientsAheadLabel).toMatch(/next in line/i);
    }

    // An authorized call of the earlier ticket moves us up by one.
    const { error: callErr } = await client.rpc("transition_queue_ticket", {
      p_ticket_id: a1.ticketId,
      p_expected_status: "waiting",
      p_next_status: "called",
      p_staff_id: "00000000-0000-4000-8000-0000000000a3",
    });
    expect(callErr).toBeNull();
    const after = await getPatientTrackPayload(p2);
    expect(after?.patientsAhead).toBe((mine?.patientsAhead ?? 0) - 1);
    const calledView = await getPatientTrackPayload(p1);
    expect(calledView?.patientsAhead).toBeNull();
    expect(calledView?.patientsAheadLabel).toBeNull();

    const other = await getPatientTrackPayload(p1);
    expect(other?.ticketCode).toBe(a1.ticketCode);
    expect(other?.ticketCode).not.toBe(a2.ticketCode);
  });

  it("patient track API requires session (static)", () => {
    const src = fs.readFileSync(path.join(ROOT, "app/api/patient/track/route.ts"), "utf8");
    expect(src).toMatch(/getPatientSession/);
    expect(src).not.toMatch(/ticketCode|ticket_code.*=/);
  });
});
