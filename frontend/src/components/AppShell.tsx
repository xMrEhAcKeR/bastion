"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BastionLogo } from "./BastionLogo";
import { ReadinessChip } from "./Readiness";
import { ThemeToggle } from "./ThemeToggle";
import { GearIcon, PlusIcon, QueueIcon } from "./ui/Icons";

const NAV = [
  { href: "/", label: "New review", Icon: PlusIcon, match: (p: string) => p === "/" },
  {
    href: "/reviews",
    label: "Reviews",
    Icon: QueueIcon,
    match: (p: string) => p.startsWith("/reviews") || p.startsWith("/scan") || p.startsWith("/jobs"),
  },
  {
    href: "/settings",
    label: "Settings",
    Icon: GearIcon,
    match: (p: string) => p.startsWith("/settings"),
  },
] as const;

/**
 * One global bar, no rail. Screens own everything below it — including the
 * second chrome row (`ContextBar`), which sticks directly beneath this one so
 * the two read as a single bar without threading page state up the tree.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="app">
      <header className="topbar">
        <Link href="/" className="topbar-brand" aria-label="Bastion — home">
          <BastionLogo size="sm" showWordmark />
        </Link>

        <nav className="topbar-nav" aria-label="Main">
          {NAV.map(({ href, label, Icon, match }) => {
            const active = match(pathname);
            return (
              <Link
                key={href}
                href={href}
                className={`topbar-link ${active ? "is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <Icon className="topbar-icon" />
                <span className="topbar-label">{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="topbar-right">
          <ReadinessChip />
          <ThemeToggle />
        </div>
      </header>

      <main className="app-main">{children}</main>
    </div>
  );
}
