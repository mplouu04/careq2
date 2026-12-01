import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { listAuditEvents } from "@/lib/admin/clinic-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const events = await listAuditEvents(75);
  return NextResponse.json({ events });
}
