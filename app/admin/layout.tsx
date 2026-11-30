import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { StaffHeader } from "@/components/layout/StaffHeader";
import { SkipToContent } from "@/components/layout/SkipToContent";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getStaffSession();
  if (!session) redirect("/login");
  if (session.staff.role !== "admin") redirect("/dashboard");

  return (
    <div className="min-h-screen bg-background">
      <SkipToContent />
      <StaffHeader staff={session.staff} />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-careq px-4 py-6 md:px-6 outline-none"
      >
        {children}
      </main>
    </div>
  );
}
