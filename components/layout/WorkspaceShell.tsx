"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import type { StaffProfile } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SkipToContent } from "@/components/layout/SkipToContent";

export type WorkspaceNavGroup = {
  id: string;
  label?: string;
  /** `matchPrefixes`: extra path prefixes that also mark the item current (nested, unlisted pages). */
  items: Array<{ href: string; label: string; matchPrefixes?: string[] }>;
};

export type WorkspaceFooterLink = { href: string; label: string; external?: boolean };

type Props = {
  staff: StaffProfile;
  nav: WorkspaceNavGroup[];
  navLabel: string;
  homeHref: string;
  roleLabel: string;
  footerLinks?: WorkspaceFooterLink[];
  wide?: boolean;
  children: React.ReactNode;
};

function navActive(
  pathname: string,
  item: { href: string; matchPrefixes?: string[] },
  homeHref: string
) {
  if (item.matchPrefixes?.some((p) => pathname.startsWith(p))) return true;
  if (item.href === homeHref) return pathname === homeHref;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

const linkClass =
  "inline-flex min-h-11 items-center rounded-md px-3 text-body-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

function NavGroups({
  nav,
  navLabel,
  homeHref,
  pathname,
  onNavigate,
}: {
  nav: WorkspaceNavGroup[];
  navLabel: string;
  homeHref: string;
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={navLabel} className="flex flex-col gap-6">
      {nav.map((group) => (
        <div key={group.id}>
          {group.label && (
            <p className="px-3 text-label-sm text-muted-foreground">{group.label}</p>
          )}
          <ul className={cn("space-y-1", group.label && "mt-2")}>
            {group.items.map((item) => {
              const active = navActive(pathname, item, homeHref);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={onNavigate}
                    className={cn(
                      "flex min-h-11 items-center rounded-md px-3 text-body-sm font-medium transition-colors duration-micro",
                      active
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function AccountFooter({
  staff,
  footerLinks,
}: {
  staff: StaffProfile;
  footerLinks: WorkspaceFooterLink[];
}) {
  const router = useRouter();

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // continue to login regardless
    }
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="border-t border-border pt-4">
      <p className="px-3 text-body-sm text-foreground">
        {staff.first_name} {staff.last_name}
      </p>
      <p className="px-3 text-label-sm text-muted-foreground">{staff.email}</p>
      <div className="mt-3 flex flex-col gap-1 px-1">
        {footerLinks.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            target={l.external ? "_blank" : undefined}
            rel={l.external ? "noopener noreferrer" : undefined}
            className={linkClass}
          >
            {l.label}
          </Link>
        ))}
        <button type="button" onClick={() => void logout()} className={cn(linkClass, "gap-2 text-left")}>
          <LogOut className="h-4 w-4" aria-hidden />
          Log out
        </button>
      </div>
    </div>
  );
}

/** Sidebar on desktop, drawer below md. Shared by admin and reception workspaces. */
export function WorkspaceShell({
  staff,
  nav,
  navLabel,
  homeHref,
  roleLabel,
  footerLinks = [],
  wide = false,
  children,
}: Props) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const drawerId = useId();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const groups = (onNavigate?: () => void) => (
    <NavGroups
      nav={nav}
      navLabel={navLabel}
      homeHref={homeHref}
      pathname={pathname}
      onNavigate={onNavigate}
    />
  );

  return (
    <div className="min-h-screen bg-background">
      <SkipToContent />
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-card px-3 py-4 md:flex lg:w-64">
          <div className="mb-6 px-3">
            <Link href={homeHref} className="text-title-md font-bold text-primary">
              CAREQ
            </Link>
            <p className="text-label-sm text-muted-foreground">{roleLabel}</p>
          </div>
          <div className="flex-1 overflow-y-auto">{groups()}</div>
          <AccountFooter staff={staff} footerLinks={footerLinks} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="careq-navbar sticky top-0 z-40 flex h-14 items-center gap-3 px-4 md:hidden">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={open ? "Close navigation" : "Open navigation"}
              aria-expanded={open}
              aria-controls={drawerId}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X aria-hidden /> : <Menu aria-hidden />}
            </Button>
            <Link href={homeHref} className="text-title-md font-bold text-primary">
              CAREQ
            </Link>
            <span className="ml-auto text-label-sm text-muted-foreground">{roleLabel}</span>
          </header>

          {open && (
            <div className="fixed inset-0 z-50 md:hidden">
              <button
                type="button"
                className="absolute inset-0 bg-foreground/40"
                aria-label="Close navigation"
                onClick={() => setOpen(false)}
              />
              <aside
                id={drawerId}
                className="absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] flex-col bg-card px-3 py-4"
              >
                <div className="mb-4 flex items-center justify-between px-3">
                  <div>
                    <p className="text-title-md font-bold text-primary">CAREQ</p>
                    <p className="text-label-sm text-muted-foreground">{roleLabel}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Close navigation"
                    onClick={() => setOpen(false)}
                  >
                    <X aria-hidden />
                  </Button>
                </div>
                <div className="flex-1 overflow-y-auto">{groups(() => setOpen(false))}</div>
                <AccountFooter staff={staff} footerLinks={footerLinks} />
              </aside>
            </div>
          )}

          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 px-4 py-6 outline-none md:px-6 lg:px-8"
          >
            <div className={cn("mx-auto w-full", !wide && "max-w-6xl")}>{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
