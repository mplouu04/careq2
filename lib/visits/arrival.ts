import { createServiceClient } from "@/lib/supabase/service";
import type { StaffSession } from "@/lib/auth/staff";
import { hasRole } from "@/lib/auth/permissions";

export async function signalPatientArrival(params: {
  patientId: string;
  appointmentId?: string | null;
  note?: string | null;
}): Promise<{ ok: true; signalId: string } | { ok: false; error: string; status: number }> {
  const service = createServiceClient();
  if (params.appointmentId) {
    const { data: appt } = await service
      .from("appointments")
      .select("id, patient_id, status")
      .eq("id", params.appointmentId)
      .maybeSingle();
    if (!appt || appt.patient_id !== params.patientId) {
      return { ok: false, error: "Appointment not found.", status: 404 };
    }
  }

  const { data, error } = await service
    .from("patient_arrival_signals")
    .insert({
      patient_id: params.patientId,
      appointment_id: params.appointmentId ?? null,
      source: "patient",
      note: params.note ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    return { ok: false, error: "Unable to record arrival signal.", status: 400 };
  }
  return { ok: true, signalId: data.id };
}

export async function confirmArrival(params: {
  staff: StaffSession;
  patientId: string;
  appointmentId?: string | null;
  serviceId?: string | null;
  assignedDoctorStaffId?: string | null;
  idempotencyKey?: string | null;
}): Promise<
  | {
      ok: true;
      visitId: string;
      ticketId: string;
      ticketCode: string;
      sequenceNo: number;
    }
  | { ok: false; error: string; status: number }
> {
  if (!hasRole(params.staff, ["admin", "receptionist"])) {
    return { ok: false, error: "Forbidden", status: 403 };
  }

  const service = createServiceClient();
  const { data, error } = await service.rpc("confirm_patient_arrival", {
    p_staff_id: params.staff.staff.id,
    p_patient_id: params.patientId,
    p_appointment_id: params.appointmentId ?? undefined,
    p_service_id: params.serviceId ?? undefined,
    p_ticket_prefix: "Q",
    p_assigned_doctor_staff_id: params.assignedDoctorStaffId ?? undefined,
    p_idempotency_key: params.idempotencyKey ?? undefined,
  });

  if (error) {
    const msg = error.message ?? "";
    if (msg.includes("arrival_role_forbidden") || msg.includes("staff_inactive")) {
      return { ok: false, error: "Forbidden", status: 403 };
    }
    if (msg.includes("appointment_not_eligible") || msg.includes("patient_not_found")) {
      return { ok: false, error: "Arrival not eligible.", status: 409 };
    }
    if (msg.includes("uq_visits_one_active") || msg.includes("duplicate")) {
      return { ok: false, error: "Patient already has an active visit.", status: 409 };
    }
    return { ok: false, error: "Unable to confirm arrival.", status: 400 };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.out_visit_id) {
    return { ok: false, error: "Unable to confirm arrival.", status: 400 };
  }

  return {
    ok: true,
    visitId: row.out_visit_id as string,
    ticketId: row.out_ticket_id as string,
    ticketCode: row.out_ticket_code as string,
    sequenceNo: Number(row.out_sequence_no),
  };
}
