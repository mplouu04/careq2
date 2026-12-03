import { NextResponse } from "next/server";
import { getClinicSnapshot } from "@/lib/clinic-snapshot";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { revision } = await getClinicSnapshot(new URL(request.url).searchParams.get("scope") === "branding");
  return NextResponse.json({ revision }, { headers: { "Cache-Control": "no-store" } });
}
