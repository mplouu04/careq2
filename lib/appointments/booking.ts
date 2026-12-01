import { createServiceClient } from "@/lib/supabase/service";
import type { StaffSession } from "@/lib/auth/staff";
import type { Database } from "@/types/database";
import { hasRole } from "@/lib/auth/permissions";

export type BookInput = {
  patientId: string;
  slotId: string;
  serviceId: string;
  preferredDoctorStaffId?: string | null;
  /** Preference follow-up — must match previous consulting doctor from completed visits. */
  followUpFromDoctorStaffId?: string | null;
  idempotencyKey?: string | null;
  bookedByStaffId?: string | null;
};

function mapRpcError(message: string): { error: string; status: number } {
  if (/doctor_(unavailable|not_scheduled|ineligible|capacity)/.test(message)) {
    return { error: "That doctor is unavailable for this time. Try another date or turn off the doctor preference for clinic-first booking.", status: 409 };
  }
  if (message.includes("capacity_unavailable")) {
    return { error: "That time is fully booked.", status: 409 };
  }
  if (message.includes("patient_overlap")) {
    return { error: "You already have an appointment at that time.", status: 409 };
  }
  if (message.includes("appointment_idempotency_conflict")) {
    return { error: "That request was already used for a different booking.", status: 409 };
  }
  if (message.includes("follow_up_unavailable")) {
    return { error: "Previous-doctor follow-up is not available yet.", status: 503 };
  }
  if (/slot_too_(soon|far)|outside_operating|service_unavailable/.test(message)) {
    return { error: "That time is not available.", status: 400 };
  }
  return { error: "Unable to complete booking.", status: 400 };
}

export async function bookAppointment(input: BookInput): Promise<
  | { ok: true; appointmentId: string }
  | { ok: false; error: string; status: number }
> {
  const service = createServiceClient();
  const { data, error } = await service.rpc("reserve_appointment_capacity", {
    p_slot_id: input.slotId,
    p_patient_id: input.patientId,
    p_service_id: input.serviceId,
    p_preferred_doctor_staff_id: input.preferredDoctorStaffId ?? undefined,
    p_follow_up_from_doctor_staff_id: input.followUpFromDoctorStaffId ?? undefined,
    p_booked_by_staff_id: input.bookedByStaffId ?? undefined,
    p_auto_confirmed: undefined,
    p_confirmation_note: undefined,
    p_idempotency_key: input.idempotencyKey ?? undefined,
  });

  if (error) {
    const mapped = mapRpcError(error.message ?? "");
    return { ok: false, ...mapped };
  }

  const appointmentId = data as string;
  await service.from("audit_events").insert({
    actor_staff_id: input.bookedByStaffId ?? null,
    action: "appointment_book",
    entity_table: "appointments",
    entity_id: appointmentId,
    after_data: {
      patient_id: input.patientId,
      slot_id: input.slotId,
      preferred_doctor_staff_id: input.preferredDoctorStaffId ?? null,
      booked_by_staff_id: input.bookedByStaffId ?? null,
    },
  });

  return { ok: true, appointmentId };
}

export async function cancelAppointment(params: {
  appointmentId: string;
  patientId?: string;
  staff?: StaffSession | null;
  note?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const service = createServiceClient();
  const { data: appt } = await service
    .from("appointments")
    .select("id, patient_id, status")
    .eq("id", params.appointmentId)
    .maybeSingle();

  if (!appt) return { ok: false, error: "Appointment not found.", status: 404 };

  if (params.staff) {
    if (!hasRole(params.staff, ["receptionist"])) {
      return { ok: false, error: "Forbidden", status: 403 };
    }
  } else if (!params.patientId || params.patientId !== appt.patient_id) {
    return { ok: false, error: "Forbidden", status: 403 };
  }

  const { data, error } = await service.rpc("cancel_appointment_reservation", {
    p_appointment_id: params.appointmentId,
    p_actor_staff_id: params.staff?.staff.id,
    p_cancel_note: params.note ?? undefined,
  });

  if (error || data !== true) {
    return { ok: false, error: "Unable to cancel appointment.", status: 409 };
  }
  return { ok: true };
}

export async function rescheduleAppointment(params: {
  appointmentId: string;
  newSlotId: string;
  patientId?: string;
  staff?: StaffSession | null;
  preferredDoctorStaffId?: string | null;
  idempotencyKey?: string | null;
}): Promise<
  | { ok: true; appointmentId: string }
  | { ok: false; error: string; status: number }
> {
  const service = createServiceClient();
  const { data: appt } = await service
    .from("appointments")
    .select("id, patient_id, status")
    .eq("id", params.appointmentId)
    .maybeSingle();

  if (!appt) return { ok: false, error: "Appointment not found.", status: 404 };

  if (params.staff) {
    if (!hasRole(params.staff, ["receptionist"])) {
      return { ok: false, error: "Forbidden", status: 403 };
    }
  } else if (!params.patientId || params.patientId !== appt.patient_id) {
    return { ok: false, error: "Forbidden", status: 403 };
  }

  const { data, error } = await service.rpc("reschedule_appointment_reservation", {
    p_appointment_id: params.appointmentId,
    p_new_slot_id: params.newSlotId,
    p_actor_staff_id: params.staff?.staff.id,
    p_preferred_doctor_staff_id: params.preferredDoctorStaffId ?? undefined,
    p_idempotency_key: params.idempotencyKey ?? undefined,
  });

  if (error) {
    return { ok: false, ...mapRpcError(error.message ?? "") };
  }
  return { ok: true, appointmentId: data as string };
}

export async function listPatientAppointments(patientId: string) {
  const service = createServiceClient();
  const { data, error } = await service
    .from("appointments")
    .select(
      "id, status, booked_at, cancelled_at, preferred_doctor_staff_id, capacity_slot_id, service_id, clinic_capacity_slots(slot_starts_at, slot_ends_at), clinic_services(code, name)"
    )
    .eq("patient_id", patientId)
    .order("booked_at", { ascending: false })
    .limit(50);

  if (error) throw error;
  return (data ?? []).map((row) => {
    const slot = row.clinic_capacity_slots as unknown as {
      slot_starts_at: string;
      slot_ends_at: string;
    } | null;
    const svc = row.clinic_services as unknown as { code: string; name: string } | null;
    return {
      id: row.id,
      status: row.status,
      bookedAt: row.booked_at,
      cancelledAt: row.cancelled_at,
      startsAt: slot?.slot_starts_at ?? null,
      endsAt: slot?.slot_ends_at ?? null,
      serviceCode: svc?.code ?? null,
      serviceName: svc?.name ?? null,
      hasPreferredDoctor: Boolean(row.preferred_doctor_staff_id),
    };
  });
}

/** Reception day/range list across the clinic. Dates are clinic-local YYYY-MM-DD. */
export async function listClinicAppointments(opts: {
  from: string;
  to: string;
  status?: Database["public"]["Enums"]["appointment_status"];
}) {
  const service = createServiceClient();
  // shortcut: fixed +08:00 (Asia/Manila, no DST); revisit if clinics span time zones.
  let query = service
    .from("appointments")
    .select(
      "id, status, patient_id, service_id, clinic_capacity_slots!inner(slot_starts_at), clinic_services(code, name), patients(first_name, last_name, date_of_birth)"
    )
    .gte("clinic_capacity_slots.slot_starts_at", `${opts.from}T00:00:00+08:00`)
    .lte("clinic_capacity_slots.slot_starts_at", `${opts.to}T23:59:59+08:00`)
    .order("slot_starts_at", { referencedTable: "clinic_capacity_slots", ascending: true })
    .limit(200);
  if (opts.status) query = query.eq("status", opts.status);

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? [])
    .map((row) => {
      const slot = row.clinic_capacity_slots as unknown as { slot_starts_at: string } | null;
      const svc = row.clinic_services as unknown as { code: string; name: string } | null;
      const p = row.patients as unknown as {
        first_name: string;
        last_name: string;
        date_of_birth: string;
      } | null;
      return {
        id: row.id,
        status: row.status,
        patientId: row.patient_id,
        patientName: p ? `${p.first_name} ${p.last_name}` : "Patient",
        patientDob: p?.date_of_birth ?? null,
        startsAt: slot?.slot_starts_at ?? null,
        serviceCode: svc?.code ?? null,
        serviceName: svc?.name ?? null,
      };
    })
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
}
