import { NextResponse } from "next/server";
import { withRateLimit, withStaffAuth } from "@/lib/api/with-auth";
import { createServiceClient } from "@/lib/supabase/service";
import { withLegacyUnavailable } from "@/lib/api/legacy-guard";

export const dynamic = "force-dynamic";

/** Staff search against CF-03 patients (minimal). */
export const GET = withStaffAuth(
  withRateLimit(
    "patient_search",
    async (request: Request) => {
      const term = new URL(request.url).searchParams.get("term")?.trim() ?? "";
      if (term.length < 2) {
        return NextResponse.json({ success: true, patients: [] });
      }

      const service = createServiceClient();
      const pattern = `%${term.replace(/[%_]/g, "")}%`;
      const { data, error } = await service
        .from("patients")
        .select("id, first_name, last_name, date_of_birth, email, phone_e164")
        .or(
          `first_name.ilike.${pattern},last_name.ilike.${pattern},email.ilike.${pattern},phone_e164.ilike.${pattern}`
        )
        .limit(20);

      if (error) {
        return NextResponse.json({ error: "Search failed" }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        patients: (data ?? []).map((p) => ({
          id: p.id,
          firstName: p.first_name,
          lastName: p.last_name,
          dateOfBirth: p.date_of_birth,
          email: p.email,
          phone: p.phone_e164,
        })),
      });
    },
    { max: 30, windowSeconds: 60, failClosed: true }
  )
);

/** Legacy public self-registration disabled — use /api/patient/register or /api/staff/patients. */
export const POST = withLegacyUnavailable("Legacy public patient registration");
