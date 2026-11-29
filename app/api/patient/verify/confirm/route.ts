import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { confirmEmailVerification } from "@/lib/patient/verification";
import { setEmailProofCookie } from "@/lib/patient/cookies";

export const dynamic = "force-dynamic";

const Schema = z.object({
  email: z.string().email().max(320),
  code: z.string().regex(/^\d{6}$/),
});

/** Confirm email ownership. Sets HttpOnly email-proof cookie — not a patient session. */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit("patient_verify_confirm", ip, 10, 60, true);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid or expired code." }, { status: 400 });
  }

  const result = await confirmEmailVerification(parsed.data.email, parsed.data.code);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  await setEmailProofCookie(result.proofToken);
  return NextResponse.json({ ok: true });
}
