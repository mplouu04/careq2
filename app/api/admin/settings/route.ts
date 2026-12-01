import { NextResponse } from "next/server";
import { withStaffAuth } from "@/lib/api/with-auth";

export const dynamic = "force-dynamic";

/** Legacy display_settings admin API — retired in CF-08 (use /admin/display + public queue). */
export const GET = withStaffAuth(async () => {
  return NextResponse.json(
    { error: "Legacy display settings are unavailable. Use /admin/display." },
    { status: 410 }
  );
}, ["admin"]);

export const POST = withStaffAuth(async () => {
  return NextResponse.json(
    { error: "Legacy display settings are unavailable. Use /admin/display." },
    { status: 410 }
  );
}, ["admin"]);
