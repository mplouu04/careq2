import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { WorkspaceShell } from "@/components/layout/WorkspaceShell";
import { STAFF_SHELL } from "@/lib/staff/nav";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getStaffSession();
  if (!session) redirect("/login");

  return (
    <WorkspaceShell staff={session.staff} {...STAFF_SHELL[session.staff.role]}>
      {children}
    </WorkspaceShell>
  );
}
