import type { WorkspaceFooterLink, WorkspaceNavGroup } from "@/components/layout/WorkspaceShell";
import type { StaffRole } from "@/lib/constants";
import { ADMIN_NAV } from "@/lib/admin/nav";

export type StaffShellConfig = {
  nav: WorkspaceNavGroup[];
  navLabel: string;
  homeHref: string;
  roleLabel: string;
  footerLinks: WorkspaceFooterLink[];
};

const WAITING_ROOM: WorkspaceFooterLink = { href: "/queue", label: "Waiting room display", external: true };

/** Role-specific staff navigation. Every role shares one shell, never one menu. */
export const STAFF_SHELL: Record<StaffRole, StaffShellConfig> = {
  receptionist: {
    navLabel: "Reception",
    roleLabel: "Reception",
    homeHref: "/dashboard",
    footerLinks: [WAITING_ROOM],
    nav: [
      {
        id: "desk",
        items: [
          { href: "/dashboard", label: "Overview" },
          { href: "/dashboard/appointments", label: "Appointments" },
          { href: "/dashboard/patients", label: "Patients" },
          { href: "/dashboard/arrivals", label: "Arrivals" },
          { href: "/dashboard/queue", label: "Queue" },
        ],
      },
    ],
  },
  nurse: {
    navLabel: "Nursing",
    roleLabel: "Nurse",
    homeHref: "/dashboard",
    footerLinks: [WAITING_ROOM],
    nav: [
      {
        id: "nursing",
        items: [
          { href: "/dashboard", label: "Nurse station", matchPrefixes: ["/dashboard/assessments/"] },
          { href: "/dashboard/assessment-queue", label: "Assessment queue" },
          { href: "/dashboard/completed-assessments", label: "Completed assessments" },
        ],
      },
    ],
  },
  doctor: {
    navLabel: "Consultation",
    roleLabel: "Doctor",
    homeHref: "/dashboard",
    footerLinks: [WAITING_ROOM],
    nav: [
      {
        id: "consult",
        items: [
          { href: "/dashboard", label: "Doctor station" },
          { href: "/dashboard/consultation-queue", label: "Consultation queue", matchPrefixes: ["/dashboard/assessments/"] },
          { href: "/dashboard/visit-history", label: "Visit history" },
        ],
      },
    ],
  },
  admin: {
    navLabel: "Administrator",
    roleLabel: "Admin",
    homeHref: "/admin",
    footerLinks: [{ href: "/dashboard", label: "Ops queue" }],
    nav: ADMIN_NAV,
  },
};
