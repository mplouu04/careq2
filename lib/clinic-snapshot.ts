import { createHash } from "node:crypto";
import { getClinicPublicInfoForRender } from "@/lib/clinic-public-render";
import { getClinicOperatingHours, summarizeClinicHours } from "@/lib/clinic-hours";

export async function getClinicSnapshot(brandOnly = false) {
  const [clinic, hours] = await Promise.all([
    getClinicPublicInfoForRender(),
    brandOnly ? [] : getClinicOperatingHours().catch(() => []),
  ]);
  const schedule = summarizeClinicHours(hours);
  const revision = createHash("sha256").update(JSON.stringify({ clinic, schedule })).digest("hex");
  return { clinic, schedule, revision };
}
