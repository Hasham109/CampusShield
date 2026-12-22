import { authed, jsonBody } from "@/server/http";
import { createCategory, listCategories } from "@/server/admin";

export const GET = authed(["ADMIN"], async () => ({ items: await listCategories() }));
export const POST = authed(["ADMIN"], async ({ req, user }) => createCategory(user, await jsonBody(req)));
