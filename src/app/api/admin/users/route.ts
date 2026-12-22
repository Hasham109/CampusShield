import { authed, jsonBody, searchParams } from "@/server/http";
import { createWarden, listUsers } from "@/server/admin";

export const GET = authed(["ADMIN"], async ({ req }) => {
  const q = searchParams(req);
  return listUsers({ role: q.get("role"), page: q.get("page") });
});
export const POST = authed(["ADMIN"], async ({ req, user }) => createWarden(user, await jsonBody(req)));
