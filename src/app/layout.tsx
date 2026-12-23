import type { Metadata, Viewport } from "next";
import "./globals.css";
import { currentUser } from "@/server/session";
import { Navbar } from "@/components/Navbar";

export const metadata: Metadata = { title: "CampusShield", description: "Campus complaint management portal" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser().catch(() => null);
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <Navbar user={user ? { name: user.name, role: user.role } : null} />
        <main id="main" tabIndex={-1}>
          {children}
        </main>
      </body>
    </html>
  );
}
