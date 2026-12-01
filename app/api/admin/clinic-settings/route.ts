import { NextResponse } from "next/server";
import { z } from "zod";
import { withStaffAuth } from "@/lib/api/with-auth";
import { requireStaff } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { getClinicBranding } from "@/lib/clinic-public";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(1).max(120).regex(/^[^\r\n]+$/),
  email: z.email().max(254).nullable(),
  phone: z.string().trim().max(32).regex(/^\+?[\d ()-]{5,32}$/).nullable(),
  address: z.string().trim().min(1).max(300).nullable(),
  logoPath: z.string().max(250).regex(/^\/[\w-]+(?:\/[\w-]+)*\.(?:png|jpe?g|webp|svg)$/i).nullable(),
});

export const GET = withStaffAuth(async () => {
  try {
    return NextResponse.json({ branding: await getClinicBranding() });
  } catch {
    return NextResponse.json({ error: "Unable to load clinic branding." }, { status: 500 });
  }
}, ["admin"]);

export async function POST(request: Request) {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the clinic details and try again." }, { status: 400 });
  const { name, email, phone, address, logoPath } = parsed.data;
  const patch = {
    clinic_name: name,
    clinic_email: email,
    clinic_phone: phone,
    clinic_address: address,
    clinic_logo_path: logoPath,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await createServiceClient().from("clinic_booking_settings").update(patch).eq("id", 1).select("id").single();
  if (error || !data) return NextResponse.json({ error: "Unable to save clinic branding." }, { status: 500 });
  await logAudit({
    userId: auth.session.userId,
    action: "clinic_branding_update",
    tableName: "clinic_booking_settings",
    recordId: null,
    ipAddress: getClientIp(request),
    newValues: patch,
  });
  return NextResponse.json({ branding: parsed.data });
}
