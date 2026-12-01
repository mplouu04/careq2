import { createServiceClient } from "@/lib/supabase/service";
import { logAudit } from "@/lib/audit";
import { STAFF_ROLES, type StaffRole } from "@/lib/constants";
import { sanitize, isValidEmail } from "@/lib/utils";
import { syncStaffMetadata } from "@/lib/staff-metadata";
import { broadcastDoctorsChanged } from "@/lib/supabase/broadcast";

export async function listStaff() {
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("staff_profiles")
    .select("id, auth_user_id, first_name, last_name, email, role, is_active, created_at")
    .order("last_name");
  return data ?? [];
}

export async function registerStaff(params: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  role: string;
  requestingUserId: string;
  ip: string;
}) {
  const supabase = createServiceClient();
  const emailNorm = params.email.trim().toLowerCase();
  const role = params.role.trim().toLowerCase();

  if (!(STAFF_ROLES as readonly string[]).includes(role)) {
    return {
      error: `Invalid role. Must be one of: ${STAFF_ROLES.join(", ")}`,
      status: 400 as const,
    };
  }

  const { data: existing } = await supabase
    .from("staff_profiles")
    .select("id")
    .eq("email", emailNorm)
    .maybeSingle();
  if (existing) {
    return { error: "Email already registered", status: 409 as const };
  }

  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email: emailNorm,
    password: params.password,
    email_confirm: true,
    user_metadata: {
      first_name: params.firstName,
      last_name: params.lastName,
    },
  });

  if (authError || !authUser.user) {
    const msg = (authError?.message ?? "").toLowerCase();
    if (msg.includes("already registered") || msg.includes("already been registered")) {
      return { error: "A user with this email already exists.", status: 409 as const };
    }
    return { error: authError?.message ?? "Unable to create auth user.", status: 500 as const };
  }

  const { data: profile, error: staffError } = await supabase
    .from("staff_profiles")
    .insert({
      auth_user_id: authUser.user.id,
      first_name: params.firstName.trim(),
      last_name: params.lastName.trim(),
      email: emailNorm,
      role: role as StaffRole,
      is_active: true,
    })
    .select("id")
    .single();

  if (staffError || !profile) {
    await supabase.auth.admin.deleteUser(authUser.user.id);
    return {
      error: "Failed to create staff profile. Please try again.",
      status: 500 as const,
    };
  }

  await syncStaffMetadata({
    userId: authUser.user.id,
    firstName: params.firstName.trim(),
    lastName: params.lastName.trim(),
    role: role as StaffRole,
    isActive: true,
  });

  void logAudit({
    userId: params.requestingUserId,
    action: "staff_create",
    tableName: "staff_profiles",
    recordId: profile.id,
    ipAddress: params.ip,
  });

  return { success: true as const, staff_id: profile.id };
}

export async function updateStaff(params: {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  requestingUserId: string;
  ip: string;
}) {
  const supabase = createServiceClient();
  const firstName = sanitize(params.firstName, 100);
  const lastName = sanitize(params.lastName, 100);
  const emailRaw = sanitize(params.email, 254).toLowerCase();
  const role = sanitize(params.role, 30).toLowerCase();

  if (!isValidEmail(emailRaw)) {
    return { error: "Invalid email address", status: 400 as const };
  }
  if (!(STAFF_ROLES as readonly string[]).includes(role)) {
    return {
      error: `Invalid role. Must be one of: ${STAFF_ROLES.join(", ")}`,
      status: 400 as const,
    };
  }

  const { data: dup } = await supabase
    .from("staff_profiles")
    .select("id")
    .eq("email", emailRaw)
    .neq("id", params.id)
    .maybeSingle();
  if (dup) {
    return { error: "Email already in use by another staff member", status: 409 as const };
  }

  const { data: row, error } = await supabase
    .from("staff_profiles")
    .update({
      first_name: firstName,
      last_name: lastName,
      email: emailRaw,
      role: role as StaffRole,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.id)
    .select("id, auth_user_id, is_active")
    .single();

  if (error || !row) {
    return { error: "Update failed", status: 500 as const };
  }

  if (row.auth_user_id) {
    await syncStaffMetadata({
      userId: row.auth_user_id,
      firstName,
      lastName,
      role: role as StaffRole,
      isActive: row.is_active ?? true,
    });
  }

  void logAudit({
    userId: params.requestingUserId,
    action: "staff_update",
    tableName: "staff_profiles",
    recordId: params.id,
    ipAddress: params.ip,
  });

  return { success: true as const };
}

export async function toggleStaffActive(params: {
  id: string;
  requestingUserId: string;
  ip: string;
}) {
  // Same-id shortcut (Auth id or staff id) before any DB round-trip.
  if (params.id === params.requestingUserId) {
    return { error: "You cannot deactivate your own account", status: 400 as const };
  }

  const supabase = createServiceClient();
  const { data: current } = await supabase
    .from("staff_profiles")
    .select("is_active, first_name, last_name, role, auth_user_id")
    .eq("id", params.id)
    .single();

  if (!current) {
    return { error: "Staff member not found", status: 404 as const };
  }

  if (current.auth_user_id && current.auth_user_id === params.requestingUserId) {
    return { error: "You cannot deactivate your own account", status: 400 as const };
  }

  const newActive = !(current.is_active ?? true);
  const { error: updateError } = await supabase
    .from("staff_profiles")
    .update({ is_active: newActive, updated_at: new Date().toISOString() })
    .eq("id", params.id);

  if (updateError) {
    return { error: "Failed to update staff status", status: 500 as const };
  }

  if (newActive && current.auth_user_id) {
    await syncStaffMetadata({
      userId: current.auth_user_id,
      firstName: current.first_name,
      lastName: current.last_name,
      role: current.role as StaffRole,
      isActive: true,
    });
  }

  void logAudit({
    userId: params.requestingUserId,
    action: "staff_toggle",
    tableName: "staff_profiles",
    recordId: params.id,
    ipAddress: params.ip,
    newValues: { is_active: newActive },
  });

  if (current.role === "doctor") {
    void broadcastDoctorsChanged({
      id: params.id,
      is_active: newActive,
      action: newActive ? "activate" : "deactivate",
      at: new Date().toISOString(),
    });
  }

  return { success: true as const, is_active: newActive };
}
