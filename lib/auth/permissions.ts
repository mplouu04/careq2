import type { StaffRole } from "@/lib/constants";
import type { QueueTicketStatus } from "@/types/database";
import type { StaffSession } from "@/lib/auth/staff";

/** Clinical workflow roles — admin is intentionally excluded. */
export const CLINICAL_ROLES: readonly StaffRole[] = [
  "receptionist",
  "nurse",
  "doctor",
] as const;

/**
 * Reception desk mutations (register, link-email, assisted book, arrival/ticket).
 * CF-08: administrator configures the clinic and may view read-only ops; not desk work.
 */
export const DESK_ROLES: readonly StaffRole[] = ["receptionist"] as const;

export function isAdmin(session: StaffSession): boolean {
  return session.staff.role === "admin";
}

export function hasRole(session: StaffSession, roles: readonly StaffRole[]): boolean {
  return roles.includes(session.staff.role);
}

export function requireRoles(
  session: StaffSession,
  roles: readonly StaffRole[]
): { ok: true } | { ok: false; error: string; status: 403 } {
  if (!hasRole(session, roles)) {
    return { ok: false, error: "Forbidden", status: 403 };
  }
  return { ok: true };
}

/**
 * Fail-closed matrix for queue transitions.
 * Admin does not receive clinical transition rights by virtue of being admin.
 */
export function rolesForQueueTransition(
  from: QueueTicketStatus,
  to: QueueTicketStatus
): readonly StaffRole[] | null {
  if (from === "waiting" && to === "called") {
    return ["receptionist", "nurse", "doctor"];
  }
  if (from === "called" && to === "with_nurse") return ["nurse"];
  // with_nurse -> ready_for_doctor only via complete_nursing_assessment (atomic handoff).
  if ((from === "called" || from === "ready_for_doctor") && to === "with_doctor") return ["doctor"];
  if (
    (from === "called" ||
      from === "with_nurse" ||
      from === "ready_for_doctor" ||
      from === "with_doctor") &&
    to === "completed"
  ) {
    return ["doctor"];
  }
  if (from === "ready_for_doctor" && to === "cancelled") return ["nurse", "doctor"];
  if (
    (from === "waiting" ||
      from === "called" ||
      from === "with_nurse" ||
      from === "with_doctor") &&
    (to === "no_show" || to === "cancelled")
  ) {
    return ["receptionist", "nurse", "doctor"];
  }
  return null;
}

export function canTransitionQueue(
  session: StaffSession,
  from: QueueTicketStatus,
  to: QueueTicketStatus
): boolean {
  const allowed = rolesForQueueTransition(from, to);
  if (!allowed) return false;
  return hasRole(session, allowed);
}

/**
 * Assignment check for doctor-scoped actions.
 * Only an explicit clinical assignment binds; a patient's preferred doctor never does.
 */
export function assertDoctorAssignment(params: {
  session: StaffSession;
  assignedDoctorId: string | null | undefined;
}): { ok: true } | { ok: false; error: string; status: 403 } {
  if (params.session.staff.role !== "doctor") {
    return { ok: false, error: "Forbidden", status: 403 };
  }
  if (
    params.assignedDoctorId &&
    params.assignedDoctorId !== params.session.staff.id
  ) {
    return { ok: false, error: "Assignment mismatch", status: 403 };
  }
  return { ok: true };
}

export function assertRoomAssignment(params: {
  requestedRoomId: string | null | undefined;
  allowedRoomIds: readonly string[] | null | undefined;
}): { ok: true } | { ok: false; error: string; status: 403 } {
  if (!params.requestedRoomId) return { ok: true };
  if (!params.allowedRoomIds || params.allowedRoomIds.length === 0) {
    return { ok: false, error: "Room assignment required", status: 403 };
  }
  if (!params.allowedRoomIds.includes(params.requestedRoomId)) {
    return { ok: false, error: "Assignment mismatch", status: 403 };
  }
  return { ok: true };
}
