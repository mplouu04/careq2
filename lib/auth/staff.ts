import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { StaffRole } from "@/lib/constants";
import type { StaffProfileRow } from "@/types/database";

export type StaffProfile = Pick<
  StaffProfileRow,
  "id" | "first_name" | "last_name" | "email" | "role" | "is_active"
>;

export type StaffSession = {
  userId: string;
  staff: StaffProfile;
};

/**
 * Resolve the active staff profile from a verified Auth session.
 * Uses staff_profiles.auth_user_id — never trusts client-supplied staff ids or user metadata.
 */
export const getStaffSession = cache(async (): Promise<StaffSession | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const service = createServiceClient();
  const { data: staff, error } = await service
    .from("staff_profiles")
    .select("id, first_name, last_name, email, role, is_active")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (error || !staff || staff.is_active !== true) return null;

  return {
    userId: user.id,
    staff: {
      id: staff.id,
      first_name: staff.first_name,
      last_name: staff.last_name,
      email: staff.email,
      role: staff.role as StaffRole,
      is_active: staff.is_active,
    },
  };
});

export async function requireStaff(roles?: StaffRole[]) {
  const session = await getStaffSession();
  if (!session) {
    return { error: "Unauthorized", status: 401 as const };
  }
  if (roles && !roles.includes(session.staff.role)) {
    return { error: "Forbidden", status: 403 as const };
  }
  return { session };
}

export async function requireAdmin() {
  return requireStaff(["admin"]);
}

export async function signOutStaff() {
  const supabase = await createClient();
  await supabase.auth.signOut();
}
