"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { Menu, X, LogOut } from "lucide-react";
import type { StaffProfile } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const ROLE_LABEL: Record<string, string> = {
  admin: "Admin",
  receptionist: "Reception",
  nurse: "Nurse",
  doctor: "Doctor",
};

export function StaffHeader({ staff }: { staff: StaffProfile }) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Proceed to login regardless
    }
    router.push("/login");
    router.refresh();
  }

  const displayName =
    staff.role === "doctor"
      ? `Dr. ${staff.last_name}`
      : `${staff.first_name} ${staff.last_name}`;
  const roleLabel = ROLE_LABEL[staff.role] ?? staff.role;

  const links: Array<{ href: string; label: string; external?: boolean }> = [
    { href: "/dashboard", label: "Queue" },
  ];
  if (staff.role === "admin" || staff.role === "receptionist") {
    links.push({ href: "/dashboard/booking", label: "Booking" });
  }
  links.push({ href: "/queue", label: "Waiting-room display", external: true });
  if (staff.role === "admin") {
    links.push({ href: "/admin", label: "Admin" });
  }

  const isActive = (href: string) => pathname === href;
  const linkClass = (href: string) =>
    cn(
      "inline-flex min-h-10 items-center rounded-md px-3 text-body-sm font-medium transition-colors duration-micro",
      isActive(href)
        ? "bg-accent text-accent-foreground"
        : "text-muted-foreground hover:bg-muted hover:text-foreground"
    );

  return (
    <header className="careq-navbar sticky top-0 z-50">
      <div className="max-w-careq mx-auto px-4 md:px-6 flex items-center justify-between h-14 gap-4">
        <div className="flex items-center gap-4 flex-1 min-w-0">
          <Link href="/dashboard" className="text-title-md font-bold text-primary shrink-0">
            CAREQ
          </Link>
          <nav className="hidden md:flex items-center gap-1" aria-label="Staff">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                target={link.external ? "_blank" : undefined}
                rel={link.external ? "noopener noreferrer" : undefined}
                aria-current={isActive(link.href) ? "page" : undefined}
                className={linkClass(link.href)}
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <p className="flex items-center gap-2 min-w-0 text-body-sm">
            <span className="rounded-sm bg-secondary px-2 py-0.5 text-label-sm text-secondary-foreground">
              {roleLabel}
            </span>
            <span className="hidden sm:inline truncate max-w-[12rem] text-foreground">{displayName}</span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={logout}
            className="hidden md:inline-flex"
          >
            <LogOut aria-hidden />
            Log out
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="staff-mobile-nav"
          >
            {menuOpen ? <X aria-hidden /> : <Menu aria-hidden />}
          </Button>
        </div>
      </div>

      {menuOpen && (
        <nav
          id="staff-mobile-nav"
          className="md:hidden border-t border-border bg-card flex flex-col p-2"
          aria-label="Staff mobile"
        >
          <p className="px-3 py-2 text-body-sm text-muted-foreground sm:hidden">{displayName}</p>
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              target={link.external ? "_blank" : undefined}
              rel={link.external ? "noopener noreferrer" : undefined}
              aria-current={isActive(link.href) ? "page" : undefined}
              className={cn(linkClass(link.href), "min-h-11")}
            >
              {link.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={logout}
            className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-left text-body-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <LogOut className="h-4 w-4" aria-hidden />
            Log out
          </button>
        </nav>
      )}
    </header>
  );
}
