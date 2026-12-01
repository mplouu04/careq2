import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { withRateLimit } from "@/lib/api/with-auth";

export const dynamic = "force-dynamic";

export const GET = withRateLimit(
  "doctors_list",
  async () => {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("staff_profiles")
      .select("id, first_name, last_name, is_active")
      .eq("role", "doctor")
      .eq("is_active", true)
      .order("last_name");

    if (error) {
      return NextResponse.json({ error: "Unable to load doctors." }, { status: 500 });
    }
    return NextResponse.json(
      { success: true, doctors: data ?? [] },
      {
        headers: {
          "Cache-Control": "private, no-store",
          "CDN-Cache-Control": "no-store",
          "Vercel-CDN-Cache-Control": "no-store",
        },
      }
    );
  },
  { max: 60, windowSeconds: 60, failClosed: true }
);
