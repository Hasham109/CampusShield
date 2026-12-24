import { z } from "zod";
import { authed, jsonBody } from "@/server/http";
import { deleteUser, setUserStatus, updateUserDetails } from "@/server/admin";
import { badRequest } from "@/server/errors";

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("block") }).strict(),
  z.object({ action: z.literal("unblock") }).strict(),
  z.object({ action: z.literal("deactivate") }).strict(),
  z
    .object({
      action: z.literal("update"),
      name: z.string().trim().min(2).max(100),
      hostel: z.string().trim().max(100).optional(),
      department: z.string().trim().max(100).optional(),
    })
    .strict(),
]);

export const PATCH = authed(["ADMIN"], async ({ req, user, params }) => {
  const raw = await jsonBody(req);
  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) throw badRequest("Invalid user update request");
  const b = parsed.data;
  if (b.action === "block" || b.action === "unblock" || b.action === "deactivate") {
    await setUserStatus(user, params.id, b.action);
  } else {
    await updateUserDetails(user, params.id, { name: b.name, hostel: b.hostel, department: b.department });
  }
  return { ok: true };
});

export const DELETE = authed(["ADMIN"], async ({ user, params }) => {
  await deleteUser(user, params.id);
  return { ok: true };
});
