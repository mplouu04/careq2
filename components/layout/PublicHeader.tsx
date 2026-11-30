"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

/** Patient-only public nav. Staff login stays on /login, not here. */
const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/patient/book", label: "Book" },
  { href: "/patient/here", label: "I'm here" },
  { href: "/patient/track", label: "Track" },
  { href: "/patient/visits", label: "My visits" },
] as const;

function isNavActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function PublicHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const firstLink = menuRef.current?.querySelector<HTMLElement>("a");
    firstLink?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const navLinkClass = (active: boolean) =>
    cn(
      "flex min-h-11 items-center text-body-md font-medium transition-colors duration-micro",
      active ? "font-semibold text-primary" : "text-muted-foreground hover:text-foreground"
    );

  return (
    <header className="careq-navbar sticky top-0 z-50">
      <div className="mx-auto flex h-auto min-h-16 max-w-careq items-center justify-between gap-2 px-margin-mobile py-2 md:h-16 md:px-margin-desktop md:py-0">
        <div className="flex min-w-0 flex-1 items-center gap-md md:gap-lg">
          <Link href="/" className="shrink-0 text-headline-md font-bold text-primary">
            CAREQ
          </Link>
          <nav className="hidden items-center gap-md md:flex xl:gap-lg" aria-label="Main">
            {NAV_LINKS.map(({ href, label }) => {
              const active = isNavActive(href, pathname);
              return (
                <Link
                  key={href}
                  href={href}
                  className={navLinkClass(active)}
                  aria-current={active ? "page" : undefined}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="hidden shrink-0 sm:block">
          <Link href="/patient/here" className={buttonVariants()}>
            I&apos;m here
          </Link>
        </div>

        <button
          ref={toggleRef}
          type="button"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-primary transition-colors hover:bg-muted md:hidden"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
        >
          {menuOpen ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}
        </button>
      </div>

      {menuOpen && (
        <nav
          ref={menuRef}
          id="mobile-nav"
          className="flex flex-col border-t border-border bg-card md:hidden"
          aria-label="Mobile"
        >
          {NAV_LINKS.map(({ href, label }) => {
            const active = isNavActive(href, pathname);
            return (
              <Link
                key={href}
                href={href}
                className={cn("border-b border-border px-4", navLinkClass(active))}
                aria-current={active ? "page" : undefined}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
