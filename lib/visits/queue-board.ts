import { createServiceClient } from "@/lib/supabase/service";
import type { StaffSession } from "@/lib/auth/staff";
import { hasRole } from "@/lib/auth/permissions";
import { transitionQueueTicketAuthorized } from "@/lib/services/queue-transition.service";
import type { QueueTicketStatus } from "@/types/database";

export type StaffQueueRow = {
  ticketId: string;
  ticketCode: string;
  sequenceNo: number;
  status: QueueTicketStatus;
  visitId: string;
  patientId: string;
  patientName: string;
  serviceName: string | null;
  preferredDoctorId: string | null;
  assignedDoctorId: string | null;
  consultingDoctorId: string | null;
  appointmentId: string | null;
  calledAt: string | null;
  assessingNurseId: string | null;
};

/** `assessedBy`: today's hand-offs assessed by that nurse (including completed visits) instead of the active queue. */
export async function listStaffQueueToday(opts?: { assessedBy?: string }): Promise<StaffQueueRow[]> {
  const service = createServiceClient();
  const clinicDay = new Date().toLocaleString("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).slice(0, 10);

  let query = service
    .from("queue_tickets")
    .select(
      `id, ticket_code, sequence_no, status, called_at, visit_id,
       visits!inner(
         id, patient_id, appointment_id, assigned_doctor_staff_id, consulting_doctor_staff_id,
         assessing_nurse_staff_id,
         patients!inner(first_name, last_name),
         clinic_services(name),
         appointments(preferred_doctor_staff_id)
       )`
    )
    .eq("clinic_day", clinicDay);
  query = opts?.assessedBy
    ? query
        .eq("visits.assessing_nurse_staff_id", opts.assessedBy)
        .in("status", ["ready_for_doctor", "with_doctor", "completed"])
    : query.not("status", "in", "(completed,cancelled,no_show)");
  const { data, error } = await query.order("sequence_no", { ascending: true });

  if (error) throw error;

  return (data ?? []).map((row) => {
    const visit = row.visits as unknown as {
      id: string;
      patient_id: string;
      appointment_id: string | null;
      assigned_doctor_staff_id: string | null;
      consulting_doctor_staff_id: string | null;
      assessing_nurse_staff_id: string | null;
      patients: { first_name: string; last_name: string };
      clinic_services: { name: string } | null;
      appointments: { preferred_doctor_staff_id: string | null } | null;
    };
    return {
      ticketId: row.id,
      ticketCode: row.ticket_code,
      sequenceNo: row.sequence_no,
      status: row.status as QueueTicketStatus,
      visitId: visit.id,
      patientId: visit.patient_id,
      patientName: `${visit.patients.first_name} ${visit.patients.last_name}`,
      serviceName: visit.clinic_services?.name ?? null,
      preferredDoctorId: visit.appointments?.preferred_doctor_staff_id ?? null,
      assignedDoctorId: visit.assigned_doctor_staff_id,
      consultingDoctorId: visit.consulting_doctor_staff_id,
      appointmentId: visit.appointment_id,
      calledAt: row.called_at,
      assessingNurseId: visit.assessing_nurse_staff_id,
    };
  });
}

export async function callNextTicket(
  session: StaffSession,
  opts?: { roomId?: string | null; serviceId?: string | null }
): Promise<
  | { ok: true; ticketId: string }
  | { ok: false; error: string; status: number }
> {
  // Call-next is nurse/doctor operational work; desk uses arrival + no-show, not call-next.
  if (!hasRole(session, ["nurse", "doctor"])) {
    return { ok: false, error: "Forbidden", status: 403 };
  }
  const service = createServiceClient();
  const { data, error } = await service.rpc("call_next_waiting_ticket", {
    p_staff_id: session.staff.id,
    p_room_id: opts?.roomId ?? undefined,
    p_service_id: opts?.serviceId ?? undefined,
  });
  if (error) {
    const msg = error.message ?? "";
    if (msg.includes("forbidden") || msg.includes("staff_inactive")) {
      return { ok: false, error: "Forbidden", status: 403 };
    }
    return { ok: false, error: "Unable to call next patient.", status: 400 };
  }
  if (!data) return { ok: false, error: "No waiting patients.", status: 404 };
  return { ok: true, ticketId: data as string };
}

export async function progressTicket(
  session: StaffSession,
  input: {
    ticketId: string;
    expectedStatus: QueueTicketStatus;
    nextStatus: QueueTicketStatus;
    roomId?: string | null;
  }
) {
  // Targeted lookup — avoid reloading the full board on every transition.
  const service = createServiceClient();
  const { data: ticket } = await service
    .from("queue_tickets")
    .select("id, visits!inner(assigned_doctor_staff_id)")
    .eq("id", input.ticketId)
    .maybeSingle();
  const visit = ticket?.visits as unknown as { assigned_doctor_staff_id: string | null } | null;
  return transitionQueueTicketAuthorized(session, {
    ticketId: input.ticketId,
    expectedStatus: input.expectedStatus,
    nextStatus: input.nextStatus,
    roomId: input.roomId,
    assignedDoctorId: visit?.assigned_doctor_staff_id ?? null,
  });
}

export async function getPreviousConsultingDoctor(patientId: string) {
  const service = createServiceClient();
  const { data, error } = await service.rpc("previous_consulting_doctor", {
    p_patient_id: patientId,
  });
  if (error) throw error;
  return (data as string | null) ?? null;
}

export async function listCompletedVisitsForPatient(
  requesterPatientId: string,
  patientId: string
) {
  if (requesterPatientId !== patientId) {
    return { ok: false as const, error: "Forbidden", status: 403 as const };
  }
  const service = createServiceClient();
  const { data, error } = await service
    .from("visits")
    .select(
      "id, arrived_at, status, consulting_doctor_staff_id, clinic_services(name)"
    )
    .eq("patient_id", patientId)
    .eq("status", "completed")
    .order("arrived_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return {
    ok: true as const,
    visits: (data ?? []).map((v) => ({
      id: v.id,
      arrivedAt: v.arrived_at,
      consultingDoctorId: v.consulting_doctor_staff_id,
      serviceName: (v.clinic_services as unknown as { name: string } | null)?.name ?? null,
    })),
  };
}
