import { authed, jsonBody } from "@/server/http";
import { deleteUser, setUserStatus, updateUserDetails } from "@/server/admin";
import { badRequest } from "@/server/errors";

export const PATCH = authed(["ADMIN"], async ({ req, user, params }) => {
  const b = await jsonBody<{ action?: string }>(req);
  if (b.action === "block" || b.action === "unblock" || b.action === "deactivate") {
    await setUserStatus(user, params.id, b.action);
  } else if (b.action === "update") {
    await updateUserDetails(user, params.id, b);
  } else throw badRequest("Unknown action");
  return { ok: true };
});

export const DELETE = authed(["ADMIN"], async ({ user, params }) => {
  await deleteUser(user, params.id);
  return { ok: true };
});
