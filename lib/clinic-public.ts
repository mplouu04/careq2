import { getEnvSafe } from "@/lib/env";
import { clinicHoursLabel } from "@/lib/clinic-hours";
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/service";

export async function getClinicBranding() {
  const { data, error } = await createServiceClient().from("clinic_booking_settings")
    .select("clinic_name, clinic_email, clinic_phone, clinic_address, clinic_logo_path")
    .eq("id", 1).single();
  if (error) throw error;
  return {
    name: data.clinic_name ?? "",
    email: data.clinic_email,
    phone: data.clinic_phone,
    address: data.clinic_address,
    logoPath: data.clinic_logo_path,
  };
}

/** Public-facing clinic identity for notices, footer, and emails. */
export type ClinicPublicInfo = {
  name: string;
  email: string | null;
  logoPath: string | null;
  address: string | null;
  phone: string | null;
  privacyEmail: string | null;
  hoursLabel: string;
  appUrl: string | null;
};

export const getClinicPublicInfo = cache(async (): Promise<ClinicPublicInfo> => {
  const env = getEnvSafe();
  const branding = await getClinicBranding().catch(() => null);
  return {
    name: branding?.name || "Your clinic",
    address: branding?.address ?? null,
    phone: branding?.phone ?? null,
    email: branding?.email ?? null,
    logoPath: branding?.logoPath ?? null,
    privacyEmail: env?.CLINIC_PRIVACY_EMAIL?.trim() || null,
    hoursLabel: clinicHoursLabel(),
    appUrl: env?.NEXT_PUBLIC_APP_URL?.trim() || null,
  };
});
