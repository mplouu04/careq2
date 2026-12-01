import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { requireStaff } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import { listRooms, upsertRoom } from "@/lib/admin/clinic-config";

export const dynamic = "force-dynamic";

/**
 * GET /api/rooms
 * - Public: active rooms (room_code + display_name)
 * - Staff with ?all=1: all rooms
 */
export async function GET(request: Request) {
  const wantAll = new URL(request.url).searchParams.get("all") === "1";
  const supabase = createServiceClient();

  if (wantAll) {
    const auth = await requireStaff();
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const rooms = await listRooms();
    return NextResponse.json(
      { success: true, rooms },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const { data } = await supabase
    .from("rooms")
    .select("id, room_code, display_name")
    .eq("is_active", true)
    .order("display_name");
  return NextResponse.json(
    { success: true, rooms: data ?? [] },
    { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" } }
  );
}

/** POST /api/rooms — admin create/update via CF-03 room_code/display_name. */
export async function POST(request: Request) {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await request.json().catch(() => ({}));
  const roomCode = String(body.roomCode ?? body.room_code ?? body.name ?? "");
  const displayName = String(body.displayName ?? body.display_name ?? body.name ?? "");
  if (!roomCode || !displayName) {
    return NextResponse.json({ error: "Room code and display name are required" }, { status: 400 });
  }

  const result = await upsertRoom(
    {
      id: typeof body.id === "string" ? body.id : undefined,
      roomCode,
      displayName,
      isActive: body.is_active ?? body.isActive ?? true,
    },
    { userId: auth.session.userId, ip: getClientIp(request) }
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(
    { success: true, id: result.id },
    { headers: { "Cache-Control": "no-store" } }
  );
}
