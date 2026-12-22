import { authed, searchParams } from "@/server/http";
import { listAuditLogs } from "@/server/admin";

export const GET = authed(["ADMIN"], async ({ req }) => {
  const q = searchParams(req);
  return listAuditLogs({
    action: q.get("action"),
    outcome: q.get("outcome"),
    from: q.get("from"),
    to: q.get("to"),
    page: q.get("page"),
  });
});
