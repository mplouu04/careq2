import { NextResponse } from "next/server";
import { getStaffSession } from "@/lib/auth";

/** Current verified staff session (Auth + active staff_profiles). */
export async function GET() {
  const session = await getStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    userId: session.userId,
    staff: session.staff,
  });
}
