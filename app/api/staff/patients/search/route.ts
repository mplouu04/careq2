import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

/** Readable patient search for reception (no UUID typing required). */
export async function GET(request: Request) {
  const auth = await requireStaff(["receptionist"]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2 || q.length > 100) {
    return NextResponse.json({ patients: [] });
  }

  const service = createServiceClient();
  const { data, error } = await service.rpc("search_patient_identity", {
    p_staff_id: auth.session.staff.id,
    p_query: q,
  });
  if (error) {
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }

  return NextResponse.json({
    patients: (data ?? []).map((p) => ({
      id: p.id,
      name: `${p.first_name} ${p.last_name}`,
      dateOfBirth: p.date_of_birth,
      phoneLast4: p.phone_last4,
      patientNumber: p.patient_number,
    })),
  });
}
