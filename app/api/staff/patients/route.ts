import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { staffRegisterPatient } from "@/lib/patient/register";

export const dynamic = "force-dynamic";

const Schema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  phoneE164: z.string().max(20).optional().nullable(),
  email: z.string().email().max(320).optional().nullable(),
  sex: z.string().max(20).optional().nullable(),
});

/** Staff-assisted registration — email and Auth account optional. */
export async function POST(request: Request) {
  const auth = await requireStaff(["admin", "receptionist"]);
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

  const result = await staffRegisterPatient(auth.session, {
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    dateOfBirth: parsed.data.dateOfBirth,
    phoneE164: parsed.data.phoneE164,
    email: parsed.data.email,
    sex: parsed.data.sex,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, patientId: result.patientId });
}
