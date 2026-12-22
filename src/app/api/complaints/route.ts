import { authed } from "@/server/http";
import { createComplaint } from "@/server/complaints";

export const POST = authed(["STUDENT"], async ({ req, user }) => {
  const form = await req.formData();
  const file = form.get("attachment");
  const c = await createComplaint(
    user,
    {
      categoryId: String(form.get("categoryId") ?? ""),
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? ""),
      isAnonymous: form.get("isAnonymous") === "true" || form.get("isAnonymous") === "on",
    },
    file instanceof File ? file : null,
  );
  return { ok: true, trackingId: c.trackingId, id: c.id };
});
