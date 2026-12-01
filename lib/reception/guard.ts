import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";

/** Reception-only pages: admins go to /admin, clinical staff to their dashboard. */
export async function requireReceptionPage() {
  const session = await getStaffSession();
  if (!session) redirect("/login");
  if (session.staff.role === "admin") redirect("/admin");
  if (session.staff.role !== "receptionist") redirect("/dashboard");
  return session;
}

/** Optional preselected patient passed between desk pages via ?patient=&label=. */
export function patientFromSearch(sp: Record<string, string | string[] | undefined>) {
  const id = typeof sp.patient === "string" ? sp.patient : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return { id, label: typeof sp.label === "string" ? sp.label.slice(0, 120) : "Selected patient" };
}
