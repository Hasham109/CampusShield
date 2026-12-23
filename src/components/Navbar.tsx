"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoutButton } from "./LogoutButton";
import type { Role } from "@prisma/client";

const NAV: Record<Role, readonly (readonly [string, string])[]> = {
  STUDENT: [
    ["/student", "Dashboard"],
    ["/student/new", "New complaint"],
    ["/student/complaints", "My complaints"],
  ],
  WARDEN: [["/warden", "Assigned complaints"]],
  ADMIN: [
    ["/admin", "Dashboard"],
    ["/admin/unassigned", "Unassigned"],
    ["/admin/complaints", "All complaints"],
    ["/admin/users", "Users"],
    ["/admin/categories", "Categories"],
    ["/admin/reports", "Reports"],
    ["/admin/audit", "Audit logs"],
  ],
};

const HOME_BY_ROLE: Record<Role, string> = { STUDENT: "/student", WARDEN: "/warden", ADMIN: "/admin" };

export function Navbar({ user }: { user: { name: string; role: Role } | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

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

  const links = user
    ? NAV[user.role]
    : ([
        ["/login", "Sign in"],
        ["/register", "Register"],
      ] as const);

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" href={user ? HOME_BY_ROLE[user.role] : "/"}>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
          <span>CampusShield</span>
        </Link>

        <button
          type="button"
          className="menu-toggle"
          aria-expanded={open}
          aria-controls="site-nav-panel"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          )}
          <span>Menu</span>
        </button>

        <div id="site-nav-panel" className={open ? "nav-panel is-open" : "nav-panel"}>
          <nav aria-label="Main">
            <ul>
              {links.map(([href, label]) => {
                const active =
                  pathname === href ||
                  (href !== "/student" && href !== "/warden" && href !== "/admin" && pathname.startsWith(href + "/"));
                return (
                  <li key={href}>
                    <Link href={href} aria-current={active ? "page" : undefined}>
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          {user && (
            <div className="who">
              <span className="who-badge">
                {user.name} · <span className="role-pill">{user.role.toLowerCase()}</span>
              </span>
              <LogoutButton />
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
