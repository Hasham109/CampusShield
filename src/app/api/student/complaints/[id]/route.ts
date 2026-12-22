import { authed } from "@/server/http";
import { getStudentComplaint } from "@/server/complaints";

export const GET = authed(["STUDENT"], async ({ user, params }) => getStudentComplaint(user, params.id));
