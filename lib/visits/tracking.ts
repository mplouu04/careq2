import { createServiceClient } from "@/lib/supabase/service";

export type PatientTrackPayload = {
  ticketCode: string;
  statusLabel: string;
  patientsAhead: number | null;
  patientsAheadLabel: string | null;
  nextAction: string;
  destination: string | null;
  completed: boolean;
};

const STATUS_LABEL: Record<string, string> = {
  waiting: "Waiting",
  called: "Please come forward",
  with_nurse: "With the nurse",
  ready_for_doctor: "Waiting for the doctor",
  with_doctor: "With the doctor",
  completed: "Visit complete",
  cancelled: "Cancelled",
  no_show: "Marked as missed",
};

/**
 * Mirrors call_next_waiting_ticket: every waiting ticket of the clinic day, by sequence_no.
 * Call-next does not filter by doctor, so neither does this count.
 */
export async function countPatientsAhead(params: {
  clinicDay: string;
  sequenceNo: number;
}): Promise<number | null> {
  const service = createServiceClient();
  const { count, error } = await service
    .from("queue_tickets")
    .select("id", { count: "exact", head: true })
    .eq("clinic_day", params.clinicDay)
    .eq("status", "waiting")
    .lt("sequence_no", params.sequenceNo);

  return error ? null : count ?? null;
}

export async function getPatientTrackPayload(
  patientId: string
): Promise<PatientTrackPayload | null> {
  const service = createServiceClient();

  const { data: visitRow } = await service
    .from("visits")
    .select("id")
    .eq("patient_id", patientId)
    .in("status", ["arrived", "queued", "called", "in_service", "completed"])
    .order("arrived_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!visitRow) return null;

  const { data: row } = await service
    .from("queue_tickets")
    .select(
      `id, ticket_code, status, sequence_no, clinic_day, called_at, current_room_id,
       visits!inner(patient_id, status, clinic_services(name))`
    )
    .eq("visit_id", visitRow.id)
    .maybeSingle();

  if (!row) return null;

  const visitInfo = row.visits as unknown as {
    patient_id: string;
    status: string;
    clinic_services: { name: string } | null;
  };

  if (visitInfo.patient_id !== patientId) return null;
  // Tracking is a same-day surface; older visits are history, not queue state.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  if (row.clinic_day !== today) return null;

  const { data: room } = row.current_room_id
    ? await service
        .from("rooms")
        .select("display_name")
        .eq("id", row.current_room_id)
        .maybeSingle()
    : { data: null };

  const destination =
    room?.display_name ?? visitInfo.clinic_services?.name ?? null;

  const completed = row.status === "completed" || visitInfo.status === "completed";
  const showAhead = row.status === "waiting";

  let patientsAhead: number | null = null;
  let patientsAheadLabel: string | null = null;
  if (showAhead) {
    patientsAhead = await countPatientsAhead({
      clinicDay: row.clinic_day,
      sequenceNo: row.sequence_no,
    });
    if (patientsAhead === 0) {
      patientsAheadLabel = "You're next in line";
    } else if (patientsAhead != null && patientsAhead > 0) {
      patientsAheadLabel =
        patientsAhead === 1
          ? "1 patient ahead"
          : `${patientsAhead} patients ahead`;
    }
  }

  const nextAction = (() => {
    switch (row.status) {
      case "waiting":
        return patientsAhead === 0
          ? "Stay nearby — you're next."
          : "Please wait. We'll call your number.";
      case "called":
        return destination
          ? `Go to ${destination} now.`
          : "Please come to the reception desk.";
      case "with_nurse":
        return "Stay with the nurse.";
      case "ready_for_doctor":
        return "Please wait nearby. The doctor will call you.";
      case "with_doctor":
        return "Stay with the doctor.";
      case "completed":
        return "You're all set. You can leave.";
      case "no_show":
        return "Please check in again at reception.";
      case "cancelled":
        return "This visit was cancelled. Ask reception for help.";
      default:
        return "Please wait for staff guidance.";
    }
  })();

  return {
    ticketCode: row.ticket_code,
    statusLabel: STATUS_LABEL[row.status] ?? "In clinic",
    patientsAhead: showAhead ? patientsAhead : null,
    patientsAheadLabel: showAhead ? patientsAheadLabel : null,
    nextAction,
    destination,
    completed,
  };
}
