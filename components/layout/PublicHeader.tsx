"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

/** Trimmed patient nav: Home / Book / Track */
const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/patient/book", label: "Book", match: "/patient/verify" },
  { href: "/patient/track", label: "Track" },
] as const;

function isNavActive(
  href: string,
  pathname: string,
  match?: string
): boolean {
  if (href === "/") {
    return pathname === "/";
  }
  if (match && pathname.startsWith(match)) return true;
  return pathname.startsWith(href);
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
      active ? "text-primary font-semibold" : "text-muted-foreground hover:text-foreground"
    );

  return (
    <header className="careq-navbar sticky top-0 z-50">
      <div className="max-w-careq mx-auto px-margin-mobile md:px-margin-desktop flex items-center justify-between min-h-16 h-auto md:h-16 py-2 md:py-0 gap-2">
        <div className="flex items-center gap-md md:gap-lg min-w-0 flex-1">
          <Link href="/" className="text-headline-md font-bold text-primary shrink-0">
            CAREQ
          </Link>
          <nav
            className="hidden md:flex items-center gap-md xl:gap-lg"
            aria-label="Main"
          >
            {NAV_LINKS.map(({ href, label, ...rest }) => {
              const match = "match" in rest ? rest.match : undefined;
              const active = isNavActive(href, pathname, match);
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

        <div className="hidden sm:flex items-center gap-md shrink-0">
          <Link href="/checkin" className={buttonVariants()}>
            I&apos;m here
          </Link>
          <Link href="/login" className={buttonVariants({ variant: "ghost" })}>
            Staff login
          </Link>
        </div>

        <button
          ref={toggleRef}
          type="button"
          className="md:hidden text-primary p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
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
          className="md:hidden border-t border-border bg-card flex flex-col"
          aria-label="Mobile"
        >
          {NAV_LINKS.map(({ href, label, ...rest }) => {
            const match = "match" in rest ? rest.match : undefined;
            const active = isNavActive(href, pathname, match);
            return (
              <Link
                key={href}
                href={href}
                className={cn("px-4 border-b border-border", navLinkClass(active))}
                aria-current={active ? "page" : undefined}
              >
                {label}
              </Link>
            );
          })}
          <Link
            href="/checkin"
            className="px-4 py-3 text-body-md font-semibold text-primary border-b border-border min-h-[44px] flex items-center"
          >
            I&apos;m here
          </Link>
          <Link
            href="/login"
            className="px-4 py-3 text-body-md text-on-surface-variant hover:text-primary min-h-[44px] flex items-center sm:hidden"
          >
            Staff login
          </Link>
        </nav>
      )}
    </header>
  );
}
