import { authed, searchParams } from "@/server/http";
import { buildReport, parseReportFilter } from "@/server/admin";
import { reportPdf } from "@/server/pdf";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/ratelimit";
import { tooMany } from "@/server/errors";

export const GET = authed(["ADMIN"], async ({ req, user }) => {
  if (!(await rateLimit(`report-pdf:${user.id}`, 20, 3600))) throw tooMany();
  const q = searchParams(req);
  const pdf = await reportPdf(await buildReport(parseReportFilter({ from: q.get("from"), to: q.get("to") })));
  await audit({ actorUserId: user.id, action: "REPORT_EXPORTED", entityType: "Report", metadata: { format: "pdf" } });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="campusshield-report.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
});
