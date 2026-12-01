import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { adminOverviewCounts, getBookingSettings } from "@/lib/admin/clinic-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const [counts, settings] = await Promise.all([adminOverviewCounts(), getBookingSettings()]);
  return NextResponse.json({ counts, timezone: settings?.timezone ?? null });
}
