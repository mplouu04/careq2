import { redirect } from "next/navigation";

/** Legacy ref lookup retired — authenticated tracking is /patient/track. */
export default function StatusPage() {
  redirect("/patient/track");
}
