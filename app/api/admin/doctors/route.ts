import { NextResponse } from "next/server";
import { withStaffAuth } from "@/lib/api/with-auth";
import { unavailableLegacyResponse } from "@/lib/api/unavailable";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

export const GET = withStaffAuth(async (request) => {
  if (new URL(request.url).searchParams.has("doctorId")) {
    return unavailableLegacyResponse("Legacy doctor schedules");
  }
  const { data, error } = await createServiceClient().from("staff_profiles")
    .select("id, first_name, last_name, email").eq("role", "doctor").order("last_name");
  if (error) return NextResponse.json({ error: "Unable to load doctors." }, { status: 500 });
  return NextResponse.json({ success: true, doctors: data });
}, ["admin"]);

export const POST = withStaffAuth(async () => unavailableLegacyResponse("Legacy doctor schedules"), ["admin"]);
