"use client";

import type { StaffProfile } from "@/lib/auth";
import { STAFF_SHELL } from "@/lib/staff/nav";
import { WorkspaceShell } from "@/components/layout/WorkspaceShell";

export function AdminShell({
  staff,
  children,
}: {
  staff: StaffProfile;
  children: React.ReactNode;
}) {
  return (
    <WorkspaceShell staff={staff} {...STAFF_SHELL.admin}>
      {children}
    </WorkspaceShell>
  );
}
