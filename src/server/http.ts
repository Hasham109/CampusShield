import { NextResponse } from "next/server";
import { AppError, forbidden, unauthorized } from "./errors";
import { currentUser, SESSION_COOKIE, userFromToken, type SessionUser } from "./session";
import { audit } from "@/lib/audit";
import type { Role } from "@prisma/client";

export type Ctx = { req: Request; user: SessionUser & { sessionId: string }; params: Record<string, string> };
type PublicCtx = { req: Request; params: Record<string, string> };

function assertSameOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host");
  let ok = false;
  try {
    ok = !!origin && !!host && new URL(origin).host === host;
  } catch {
    ok = false;
  }
  if (!ok) throw new AppError(403, "CSRF", "Cross-site request rejected");
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof AppError) {
    return NextResponse.json({ error: { code: e.code, message: e.message, fields: e.fields } }, { status: e.status });
  }
  console.error("Unhandled error:", e instanceof Error ? e.message : "unknown"); // no stack/body to clients
  return NextResponse.json(
    { error: { code: "INTERNAL", message: "Something went wrong. Please try again." } },
    { status: 500 },
  );
}

type RouteCtx = { params: Promise<Record<string, string>> };

/** Authenticated + role-checked route. The role comes from the server session, never from the request. */
export function authed(roles: Role[], fn: (c: Ctx) => Promise<Response | object>) {
  return async (req: Request, rc: RouteCtx) => {
    try {
      assertSameOrigin(req);
      const cookie = req.headers.get("cookie") ?? "";
      const token = cookie
        .split(/;\s*/)
        .find((c) => c.startsWith(SESSION_COOKIE + "="))
        ?.slice(SESSION_COOKIE.length + 1);
      const user = (await userFromToken(token ? decodeURIComponent(token) : undefined)) ?? (await currentUser());
      if (!user) throw unauthorized();
      if (!roles.includes(user.role)) {
        await audit({
          actorUserId: user.id,
          action: "ROLE_ACCESS_DENIED",
          outcome: "DENIED",
          metadata: { path: new URL(req.url).pathname, role: user.role },
        });
        throw forbidden();
      }
      const out = await fn({ req, user, params: await rc.params });
      return out instanceof Response ? out : NextResponse.json(out);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function publicRoute(fn: (c: PublicCtx) => Promise<Response | object>) {
  return async (req: Request, rc: RouteCtx) => {
    try {
      assertSameOrigin(req);
      const out = await fn({ req, params: await rc.params });
      return out instanceof Response ? out : NextResponse.json(out);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function jsonBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    const b = await req.json();
    if (b && typeof b === "object") return b as T;
  } catch {
    /* fallthrough */
  }
  throw new AppError(400, "BAD_REQUEST", "Invalid request body");
}

export const searchParams = (req: Request) => new URL(req.url).searchParams;
