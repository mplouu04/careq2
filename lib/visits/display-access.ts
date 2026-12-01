import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { getStaffSession } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";

export const DISPLAY_COOKIE = "careq_display";
export const DISPLAY_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function hashDisplayToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function canReadDisplay(screenId?: string) {
  const token = (await cookies()).get(DISPLAY_COOKIE)?.value;
  if (token && DISPLAY_TOKEN.test(token)) {
    let query = createServiceClient().from("display_screen_sessions").select("id")
      .eq("token_hash", hashDisplayToken(token)).not("paired_at", "is", null)
      .is("revoked_at", null).gt("expires_at", new Date().toISOString());
    if (screenId) query = query.eq("id", screenId);
    const { data, error } = await query.maybeSingle();
    if (!error && data) return true;
  }
  return !screenId && (await getStaffSession())?.staff.role === "admin";
}
