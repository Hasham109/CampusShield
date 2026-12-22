import { authed, searchParams } from "@/server/http";
import { listStudentComplaints } from "@/server/complaints";

export const GET = authed(["STUDENT"], async ({ req, user }) => {
  const q = searchParams(req);
  return listStudentComplaints(user, { status: q.get("status"), categoryId: q.get("categoryId"), page: q.get("page") });
});
