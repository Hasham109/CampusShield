import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { currentUser, HOME_BY_ROLE } from "@/server/session";
import { LogoutButton } from "@/components/LogoutButton";

export const metadata: Metadata = { title: "CampusShield", description: "Campus complaint management portal" };
export const dynamic = "force-dynamic";

const NAV = {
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
} as const;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser().catch(() => null);
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="top">
          <Link className="brand" href={user ? HOME_BY_ROLE[user.role] : "/"}>
            CampusShield
          </Link>
          <nav aria-label="Main">
            {user ? (
              NAV[user.role].map(([href, label]) => (
                <Link key={href} href={href}>
                  {label}
                </Link>
              ))
            ) : (
              <>
                <Link href="/login">Sign in</Link>
                <Link href="/register">Register</Link>
              </>
            )}
          </nav>
          {user && (
            <div className="who">
              <span>
                {user.name} � {user.role.toLowerCase()}
              </span>
              <LogoutButton />
            </div>
          )}
        </header>
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
