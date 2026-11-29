import { createAdminClient } from "@/lib/supabase/admin";
import { CHECKIN_TYPE } from "@/lib/constants";
import { patientPhonesMatch } from "@/lib/phone";
import { getClinicTodayYmd, getClinicDayStartIso } from "@/lib/datetime";
import { logAudit } from "@/lib/audit";
import { format } from "date-fns";
import { normalizeAppointmentReference } from "@/lib/utils";

function formatTime12h(time: string): string {
  const [hStr, mStr] = time.split(":");
  const h = parseInt(hStr, 10);
  const m = mStr ?? "00";
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${m} ${ampm}`;
}

/** Pending always shows; other active statuses only from start of clinic day onward. */
export function isActiveAppointmentForLookup(
  status: string,
  appointmentDate: string | null | undefined,
  todayStartIso: string
): boolean {
  if (status === "pending") return true;
  if (!appointmentDate) return false;
  return new Date(appointmentDate).getTime() >= new Date(todayStartIso).getTime();
}

export async function lookupPatientAppointments(phone: string, dob: string) {
  const supabase = createAdminClient();
  const phoneDigits = phone.replace(/\D/g, "");
  const last7 = phoneDigits.slice(-7);

  let patientsQuery = supabase
    .from("patients")
    .select("id, public_id, first_name, last_name, phone, phone_normalized")
    .eq("date_of_birth", dob);

  if (phoneDigits.length === 11) {
    patientsQuery = patientsQuery.or(
      `phone_normalized.eq.${phoneDigits},phone.eq.${phoneDigits}`
    );
  } else if (last7.length === 7) {
    patientsQuery = patientsQuery.or(
      `phone_last7.eq.${last7},phone_normalized.like.%${last7},phone.like.%${last7}`
    );
  }

  const { data: patients, error: patientsError } = await patientsQuery.limit(20);

  if (patientsError) {
    console.error("[lookupPatientAppointments] patients query failed", patientsError);
    return { appointments: [], publicId: null, patientName: "" };
  }

  const matched = (patients ?? []).filter((p) => patientPhonesMatch(p, phone));

  if (!matched.length) {
    return { appointments: [], publicId: null, patientName: "" };
  }

  const ids = matched.map((p) => p.id);
  const today = getClinicTodayYmd();
  const todayStartIso = getClinicDayStartIso(today);

  const { data, error: checkinsError } = await supabase
    .from("checkins")
    .select(
      `checkin_id, reference_number, scheduled_time, appointment_date, status, reason,
       appointment_types(name),
       staff:doctor_id(first_name, last_name)`
    )
    .in("patient_id", ids)
    .eq("type_id", CHECKIN_TYPE.APPOINTMENT)
    .not("status", "in", '("cancelled","completed","no_show")')
    .order("appointment_date", { ascending: true })
    .limit(50);

  if (checkinsError) {
    console.error("[lookupPatientAppointments] checkins query failed", checkinsError);
    return { appointments: [], publicId: null, patientName: "" };
  }

  const activeRows = (data ?? []).filter((a) =>
    isActiveAppointmentForLookup(a.status, a.appointment_date, todayStartIso)
  );

  const appointments = activeRows.slice(0, 20).map((a) => {
    const doctorRaw = a.staff as unknown;
    const doctor = (Array.isArray(doctorRaw) ? doctorRaw[0] : doctorRaw) as
      | { first_name: string; last_name: string }
      | null
      | undefined;
    const typeRaw = a.appointment_types as unknown;
    const apptType = (Array.isArray(typeRaw) ? typeRaw[0] : typeRaw) as
      | { name: string }
      | null
      | undefined;
    const apptDate = a.appointment_date ? new Date(a.appointment_date) : null;

    return {
      checkinId: a.checkin_id,
      reference: a.reference_number,
      date: apptDate ? format(apptDate, "MMMM d, yyyy") : "",
      time: a.scheduled_time ? formatTime12h(a.scheduled_time.slice(0, 5)) : "",
      doctor: doctor ? `Dr. ${doctor.first_name} ${doctor.last_name}` : "",
      type: apptType?.name ?? "",
      reason: a.reason ?? "",
      status: a.status,
    };
  });

  return {
    appointments,
    publicId: matched[0]?.public_id ?? null,
    patientName: matched[0] ? `${matched[0].first_name} ${matched[0].last_name}` : "",
  };
}

export async function lookupAppointmentByReference(reference: string, phone: string) {
  const supabase = createAdminClient();
  const ref = normalizeAppointmentReference(reference);
  const phoneInput = phone.trim();

  const { data: checkin, error } = await supabase
    .from("checkins")
    .select(
      `checkin_id, reference_number, scheduled_time, appointment_date, status, reason, patient_id,
       appointment_types(name),
       staff:doctor_id(first_name, last_name),
       patients(first_name, last_name, public_id, phone, phone_normalized)`
    )
    .eq("reference_number", ref)
    .eq("type_id", CHECKIN_TYPE.APPOINTMENT)
    .maybeSingle();

  if (error) {
    console.error("[lookupAppointmentByReference] checkin query failed", error);
    return { appointments: [], publicId: null, patientName: "" };
  }

  if (!checkin) {
    return { appointments: [], publicId: null, patientName: "" };
  }

  const patientRaw = checkin.patients as unknown;
  const patient = (Array.isArray(patientRaw) ? patientRaw[0] : patientRaw) as {
    first_name: string;
    last_name: string;
    public_id: string;
    phone: string;
    phone_normalized: string | null;
  } | null;

  if (!patientPhonesMatch(patient, phoneInput)) {
    console.warn("[lookupAppointmentByReference] phone verification failed", {
      reference: ref,
      patientId: checkin.patient_id,
    });
    return { appointments: [], publicId: null, patientName: "" };
  }

  const doctorRaw = checkin.staff as unknown;
  const doctor = (Array.isArray(doctorRaw) ? doctorRaw[0] : doctorRaw) as
    | { first_name: string; last_name: string }
    | null
    | undefined;
  const typeRaw = checkin.appointment_types as unknown;
  const apptType = (Array.isArray(typeRaw) ? typeRaw[0] : typeRaw) as
    | { name: string }
    | null
    | undefined;
  const apptDate = checkin.appointment_date ? new Date(checkin.appointment_date) : null;

  return {
    appointments: [
      {
        checkinId: checkin.checkin_id,
        reference: checkin.reference_number,
        date: apptDate ? format(apptDate, "MMMM d, yyyy") : "",
        time: checkin.scheduled_time ? formatTime12h(checkin.scheduled_time.slice(0, 5)) : "",
        doctor: doctor ? `Dr. ${doctor.first_name} ${doctor.last_name}` : "",
        type: apptType?.name ?? "",
        reason: checkin.reason ?? "",
        status: checkin.status,
      },
    ],
    publicId: patient?.public_id ?? null,
    patientName: patient ? `${patient.first_name} ${patient.last_name}` : "",
  };
}

export async function cancelAppointment(
  reference: string,
  phone: string,
  audit?: { ip: string }
) {
  const supabase = createAdminClient();
  const ref = normalizeAppointmentReference(reference);
  const { data: checkin } = await supabase
    .from("checkins")
    .select("checkin_id, status, patients(phone, phone_normalized)")
    .eq("reference_number", ref)
    .eq("type_id", CHECKIN_TYPE.APPOINTMENT)
    .maybeSingle();

  if (!checkin) {
    return { error: "Appointment not found", status: 404 as const };
  }

  const terminal = ["cancelled", "completed", "no_show"];
  if (terminal.includes(checkin.status ?? "")) {
    return { error: "This appointment cannot be cancelled.", status: 409 as const };
  }

  const patientRaw = checkin.patients as unknown;
  const patient = (Array.isArray(patientRaw) ? patientRaw[0] : patientRaw) as {
    phone: string;
    phone_normalized: string | null;
  };
  if (
    !patientPhonesMatch(patient, phone)
  ) {
    return { error: "Phone number does not match.", status: 403 as const };
  }

  const { data: updated, error } = await supabase
    .from("checkins")
    .update({ status: "cancelled" })
    .eq("checkin_id", checkin.checkin_id)
    .not("status", "in", '("cancelled","completed","no_show")')
    .select("checkin_id")
    .maybeSingle();

  if (error) {
    return { error: "Failed to cancel appointment", status: 500 as const };
  }

  if (!updated) {
    return { error: "This appointment cannot be cancelled.", status: 409 as const };
  }

  void logAudit({
    action: "appt_cancel_patient",
    tableName: "checkins",
    recordId: checkin.checkin_id,
    ipAddress: audit?.ip ?? null,
    newValues: { reference, status: "cancelled" },
  });

  return { success: true as const };
}

/** @deprecated CF-04C — use lib/appointments/booking.ts */
export async function bookAppointment(..._args: unknown[]) {
  void _args;
  return {
    error: "Doctor-first booking is unavailable. Use clinic-first appointment booking.",
    status: 410 as const,
    code: "legacy_booking_retired" as const,
  };
}


export async function listStaffAppointments(filter: string) {
  const supabase = createAdminClient();
  const today = getClinicTodayYmd();

  let query = supabase
    .from("checkins")
    .select(
      `checkin_id, reference_number, scheduled_time, appointment_date, status,
       patients(first_name, last_name, phone),
       staff:doctor_id(first_name, last_name),
       appointment_types(name)`
    )
    .eq("type_id", CHECKIN_TYPE.APPOINTMENT);

  if (filter === "no_show") {
    query = query.eq("status", "no_show").order("appointment_date", { ascending: false }).limit(100);
  } else if (filter === "cancelled") {
    query = query.eq("status", "cancelled").order("appointment_date", { ascending: false }).limit(100);
  } else if (filter === "all") {
    query = query.order("appointment_date", { ascending: false }).limit(200);
  } else {
    query = query
      .gte("appointment_date", `${today}T00:00:00`)
      .not("status", "in", '("cancelled","no_show","completed")')
      .order("appointment_date", { ascending: true })
      .limit(200);
  }

  const { data, error } = await query;
  return { appointments: data ?? [], error };
}

/** Allowed staff appointment status transitions (current → action → next). */
const STAFF_APPOINTMENT_TRANSITIONS: Record<
  "confirm" | "cancel" | "no_show",
  { from: string[]; to: string }
> = {
  confirm: { from: ["pending"], to: "checked_in" },
  cancel: { from: ["pending", "checked_in", "in_progress"], to: "cancelled" },
  no_show: { from: ["pending", "checked_in"], to: "no_show" },
};

export async function staffUpdateAppointment(params: {
  checkinId: number;
  status: "confirm" | "cancel" | "no_show";
  userId: string;
  ip: string;
}) {
  const transition = STAFF_APPOINTMENT_TRANSITIONS[params.status];
  if (!transition) {
    return { error: "Invalid status action", status: 400 as const };
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("checkins")
    .update({ status: transition.to })
    .eq("checkin_id", params.checkinId)
    .in("status", transition.from)
    .select("checkin_id");

  if (error) {
    return { error: "Update failed", status: 500 as const };
  }
  if (!data?.length) {
    return {
      error: "Appointment cannot be updated from its current status",
      status: 409 as const,
    };
  }

  void logAudit({
    userId: params.userId,
    action: `appt_${params.status}`,
    tableName: "checkins",
    recordId: params.checkinId,
    ipAddress: params.ip,
  });

  return { success: true as const, status: transition.to };
}
