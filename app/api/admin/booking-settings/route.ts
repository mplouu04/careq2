import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import { getBookingSettings, updateBookingSettings } from "@/lib/admin/clinic-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const settings = await getBookingSettings();
  return NextResponse.json({ settings });
}

const Schema = z.object({
  timezone: z.string().min(1).max(64).optional(),
  autoConfirmOrdinary: z.boolean().optional(),
  minLeadMinutes: z.number().int().min(0).max(1440).optional(),
  maxAdvanceDays: z.number().int().min(1).max(365).optional(),
});

export async function POST(request: Request) {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const result = await updateBookingSettings(parsed.data, {
    userId: auth.session.userId,
    ip: getClientIp(request),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
