import { createServiceClient } from "@/lib/supabase/service";
import type { StaffSession } from "@/lib/auth/staff";
import {
  canTransitionQueue,
  assertDoctorAssignment,
  assertRoomAssignment,
} from "@/lib/auth/permissions";
import type { QueueTicketStatus } from "@/types/database";

export type TransitionQueueInput = {
  ticketId: string;
  expectedStatus: QueueTicketStatus;
  nextStatus: QueueTicketStatus;
  roomId?: string | null;
  /** Server-resolved clinical assignment; doctor transitions must match it when set. */
  assignedDoctorId?: string | null;
  /** When set, roomId must be one of these allowed rooms. */
  allowedRoomIds?: readonly string[] | null;
};

/**
 * Authorized queue transition. Actor always comes from the verified staff session.
 * Never accepts a client-supplied staff id.
 */
export async function transitionQueueTicketAuthorized(
  session: StaffSession,
  input: TransitionQueueInput
): Promise<{ ok: true } | { ok: false; error: string; status: 400 | 403 | 409 }> {
  if (!canTransitionQueue(session, input.expectedStatus, input.nextStatus)) {
    return { ok: false, error: "Forbidden", status: 403 };
  }

  const service = createServiceClient();
  if (session.staff.role === "doctor") {
    const { data: ticket, error } = await service.from("queue_tickets")
      .select("visits!inner(assigned_doctor_staff_id, consulting_doctor_staff_id)")
      .eq("id", input.ticketId)
      .maybeSingle();
    if (error || !ticket) return { ok: false, error: "Consultation unavailable", status: 403 };
    const visit = ticket.visits;
    if (input.expectedStatus === "with_doctor" && visit.consulting_doctor_staff_id !== session.staff.id) {
      return { ok: false, error: "Assignment mismatch", status: 403 };
    }
    const assignment = assertDoctorAssignment({
      session,
      assignedDoctorId: visit.consulting_doctor_staff_id ?? visit.assigned_doctor_staff_id,
    });
    if (!assignment.ok) return assignment;
  }

  if (input.roomId) {
    const roomCheck = assertRoomAssignment({
      requestedRoomId: input.roomId,
      allowedRoomIds: input.allowedRoomIds,
    });
    if (!roomCheck.ok) return roomCheck;
  }

  const { data, error } = await service.rpc("transition_queue_ticket", {
    p_ticket_id: input.ticketId,
    p_expected_status: input.expectedStatus,
    p_next_status: input.nextStatus,
    p_staff_id: session.staff.id,
    p_room_id: input.roomId ?? undefined,
  });

  if (error) {
    const msg = error.message ?? "";
    if (msg.includes("booked_visit_cancellation_restricted")) {
      return { ok: false, error: "Cancellation after arrival is unavailable for booked visits.", status: 409 };
    }
    if (msg.includes("queue_transition_forbidden") || msg.includes("staff_inactive")) {
      return { ok: false, error: "Forbidden", status: 403 };
    }
    if (msg.includes("doctor_assignment_mismatch") || msg.includes("room_inactive")) {
      return { ok: false, error: "Assignment mismatch", status: 403 };
    }
    return { ok: false, error: "Transition failed", status: 400 };
  }

  if (data !== true) {
    return { ok: false, error: "Conflict", status: 409 };
  }

  return { ok: true };
}
