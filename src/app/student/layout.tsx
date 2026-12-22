import { requireRole } from "@/server/guard";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireRole("STUDENT");
  return <>{children}</>;
}
