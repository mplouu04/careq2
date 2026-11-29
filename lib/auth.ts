/**
 * Staff authentication entrypoint.
 * Implementation lives in lib/auth/staff.ts (CF-04A).
 */
export {
  getStaffSession,
  requireStaff,
  requireAdmin,
  signOutStaff,
  type StaffProfile,
  type StaffSession,
} from "@/lib/auth/staff";
