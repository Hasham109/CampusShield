import { authed, searchParams } from "@/server/http";
import { buildReport, parseReportFilter } from "@/server/admin";

export const GET = authed(["ADMIN"], async ({ req }) => {
  const q = searchParams(req);
  return buildReport(parseReportFilter({ from: q.get("from"), to: q.get("to") }));
});
