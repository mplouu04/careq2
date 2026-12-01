import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { staffRegisterPatient } from "@/lib/patient/register";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

const Schema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  phoneE164: z.string().max(20).optional().nullable(),
  email: z.string().email().max(320).optional().nullable(),
  sex: z.string().max(20).optional().nullable(),
  patientNumber: z.string().trim().regex(/^P-\d+$/i).optional(),
  reviewReason: z.string().trim().min(5).max(250).optional(),
  requestId: z.string().uuid().optional(),
});

/** Staff-assisted registration — email and Auth account optional. */
export async function POST(request: Request) {
  const auth = await requireStaff(["receptionist"]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid patient details." }, { status: 400 });
  }

  const result = await staffRegisterPatient(auth.session, parsed.data);

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const { data } = await createServiceClient().from("patients").select("patient_number")
    .eq("id", result.patientId).single();
  return NextResponse.json({ ok: true, patientId: result.patientId, patientNumber: data?.patient_number });
}
