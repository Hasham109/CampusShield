import { authed, searchParams } from "@/server/http";
import { listAdminComplaints } from "@/server/complaints";

export const GET = authed(["ADMIN"], async ({ req }) =>
  listAdminComplaints({ unassigned: true, page: searchParams(req).get("page") }),
);
