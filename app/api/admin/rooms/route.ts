import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import { listRooms, upsertRoom } from "@/lib/admin/clinic-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const rooms = await listRooms();
  return NextResponse.json({ rooms });
}

const Schema = z.object({
  id: z.string().uuid().optional(),
  roomCode: z.string().min(1).max(40),
  displayName: z.string().min(1).max(120),
  isActive: z.boolean().optional(),
});

export async function POST(request: Request) {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const result = await upsertRoom(parsed.data, {
    userId: auth.session.userId,
    ip: getClientIp(request),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, id: result.id });
}
