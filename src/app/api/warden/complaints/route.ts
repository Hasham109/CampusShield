import { authed, searchParams } from "@/server/http";
import { listWardenComplaints } from "@/server/complaints";

export const GET = authed(["WARDEN"], async ({ req, user }) => {
  const q = searchParams(req);
  return listWardenComplaints(user, { status: q.get("status"), categoryId: q.get("categoryId"), page: q.get("page") });
});
