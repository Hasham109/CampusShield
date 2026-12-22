import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/guard";
import { getWardenComplaint } from "@/server/complaints";
import { StaffComplaintView } from "@/components/StaffComplaintView";
import { AppError } from "@/server/errors";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("WARDEN");
  const { id } = await params;
  const c = await getWardenComplaint(user, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <>
      <p>
        <Link href="/warden">? Assigned complaints</Link>
      </p>
      <StaffComplaintView c={c} statusEndpoint={`/api/warden/complaints/${c.id}/status`} />
    </>
  );
}
