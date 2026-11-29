import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { staffLinkPatientEmail } from "@/lib/patient/register";

export const dynamic = "force-dynamic";

const Schema = z.object({
  patientId: z.string().uuid(),
  email: z.string().email().max(320),
});

/** Authorized staff enrollment: link email to an existing patient record. */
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
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const result = await staffLinkPatientEmail(
    auth.session,
    parsed.data.patientId,
    parsed.data.email
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true });
}
