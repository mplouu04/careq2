import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { requestEmailVerification } from "@/lib/patient/verification";

export const dynamic = "force-dynamic";

const Schema = z.object({
  email: z.string().email().max(320),
});

/** Start email ownership challenge. Generic response resists enumeration. */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit("patient_verify_request", ip, 5, 60, true);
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
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  const result = await requestEmailVerification(parsed.data.email);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true });
}
