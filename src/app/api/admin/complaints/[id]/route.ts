import { authed } from "@/server/http";
import { getAdminComplaint } from "@/server/complaints";

export const GET = authed(["ADMIN"], async ({ user, params }) => getAdminComplaint(user, params.id));
