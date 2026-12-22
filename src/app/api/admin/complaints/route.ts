import { authed, searchParams } from "@/server/http";
import { listAdminComplaints } from "@/server/complaints";

export const GET = authed(["ADMIN"], async ({ req }) => {
  const q = searchParams(req);
  return listAdminComplaints({
    status: q.get("status"),
    categoryId: q.get("categoryId"),
    wardenId: q.get("wardenId"),
    trackingId: q.get("trackingId"),
    page: q.get("page"),
  });
});
