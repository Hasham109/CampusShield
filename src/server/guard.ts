import { redirect } from "next/navigation";
import { currentUser, HOME_BY_ROLE } from "./session";
import type { Role } from "@prisma/client";

/** Page-level guard (defense in depth; every API/service call enforces its own checks too). */
export async function requireRole(role: Role) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== role) redirect(HOME_BY_ROLE[user.role]);
  return user;
}
