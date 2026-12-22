import { authed, jsonBody } from "@/server/http";
import { deleteCategory, updateCategory } from "@/server/admin";

export const PATCH = authed(["ADMIN"], async ({ req, user, params }) => {
  await updateCategory(user, params.id, await jsonBody(req));
  return { ok: true };
});
export const DELETE = authed(["ADMIN"], async ({ user, params }) => {
  await deleteCategory(user, params.id);
  return { ok: true };
});
