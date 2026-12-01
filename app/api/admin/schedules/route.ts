import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import {
  listDoctorAvailability,
  listOperatingHours,
  upsertOperatingHours,
} from "@/lib/admin/clinic-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const [hours, availability] = await Promise.all([
    listOperatingHours(),
    listDoctorAvailability(),
  ]);
  return NextResponse.json({ hours, availability });
}

const Schema = z.object({
  hours: z.array(
    z.object({
      weekday: z.number().int().min(0).max(6),
      opens_local: z.string().regex(/^\d{2}:\d{2}$/),
      closes_local: z.string().regex(/^\d{2}:\d{2}$/),
      is_closed: z.boolean(),
    })
  ),
});

export async function POST(request: Request) {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const result = await upsertOperatingHours(parsed.data.hours, {
    userId: auth.session.staff.id,
    ip: getClientIp(request),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
