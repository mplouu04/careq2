export type AdminNavItem = {
  href: string;
  label: string;
};

export type AdminNavGroup = {
  id: string;
  label: string;
  items: AdminNavItem[];
};

/** Owner-approved CF-08 administrator navigation. */
export const ADMIN_NAV: AdminNavGroup[] = [
  {
    id: "general",
    label: "General",
    items: [{ href: "/admin", label: "Overview" }],
  },
  {
    id: "clinic",
    label: "Clinic management",
    items: [
      { href: "/admin/staff", label: "Staff" },
      { href: "/admin/schedules", label: "Schedules" },
      { href: "/admin/booking-settings", label: "Booking settings" },
      { href: "/admin/services", label: "Services" },
      { href: "/admin/rooms", label: "Rooms" },
    ],
  },
  {
    id: "system",
    label: "System",
    items: [
      { href: "/admin/display", label: "Display" },
      { href: "/admin/audit", label: "Audit history" },
      { href: "/admin/clinic-settings", label: "Clinic settings" },
    ],
  },
];

export function adminPageTitle(pathname: string): string {
  for (const group of ADMIN_NAV) {
    for (const item of group.items) {
      if (item.href === pathname) return item.label;
    }
  }
  return "Administration";
}
