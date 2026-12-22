import { authed } from "@/server/http";
import { getWardenComplaint } from "@/server/complaints";

export const GET = authed(["WARDEN"], async ({ user, params }) => getWardenComplaint(user, params.id));
