import { NextResponse } from "next/server";
import { AppError, forbidden, unauthorized } from "./errors";
import { currentUser, SESSION_COOKIE, userFromToken, type SessionUser } from "./session";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import type { Role } from "@prisma/client";

export type Ctx = { req: Request; user: SessionUser & { sessionId: string }; params: Record<string, string> };
type PublicCtx = { req: Request; params: Record<string, string> };

function allowedOriginHosts(): Set<string> {
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(env().APP_URL).host.toLowerCase());
  } catch {
    /* validated by env() */
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    hosts.add(process.env.VERCEL_PROJECT_PRODUCTION_URL.trim().toLowerCase());
  }
  if (process.env.VERCEL_URL) {
    hosts.add(process.env.VERCEL_URL.trim().toLowerCase());
  }
  if (process.env.NODE_ENV !== "production") {
    hosts.add("localhost:3000");
    hosts.add("127.0.0.1:3000");
  }
  return hosts;
}

/**
 * Verifies same-origin state-changing requests against configured canonical hosts
 * (does not trust spoofable X-Forwarded-Host headers).
 */
export function assertSameOrigin(req: Request): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    throw new AppError(403, "CSRF", "Cross-site request rejected");
  }
  const origin = req.headers.get("origin");
  if (!origin) {
    throw new AppError(403, "CSRF", "Cross-site request rejected");
  }
  let originHost = "";
  let originProto = "";
  try {
    const u = new URL(origin);
    originHost = u.host.toLowerCase();
    originProto = u.protocol;
  } catch {
    throw new AppError(403, "CSRF", "Cross-site request rejected");
  }
  if (process.env.NODE_ENV === "production" && originProto !== "https:") {
    throw new AppError(403, "CSRF", "Cross-site request rejected");
  }
  if (!allowedOriginHosts().has(originHost)) {
    throw new AppError(403, "CSRF", "Cross-site request rejected");
  }
}

export function clientIp(req: Request): string {
  const realIp = req.headers.get("x-real-ip")?.trim();
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidate = realIp || forwarded || "unknown";
  return candidate.replace(/[^a-fA-F0-9.:]/g, "").slice(0, 64) || "unknown";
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

function withPrivateNoStore(res: Response): Response {
  const headers = new Headers(res.headers);
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "private, no-store");
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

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
      const res = out instanceof Response ? out : NextResponse.json(out);
      return withPrivateNoStore(res);
    } catch (e) {
      if (e instanceof AppError && e.code === "CSRF") {
        await audit({ action: "CSRF_REJECTED", outcome: "DENIED", metadata: { ip: clientIp(req) } }).catch(() => {});
      }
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
      if (e instanceof AppError && e.code === "CSRF") {
        await audit({ action: "CSRF_REJECTED", outcome: "DENIED", metadata: { ip: clientIp(req) } }).catch(() => {});
      }
      return errorResponse(e);
    }
  };
}

const MAX_JSON_BYTES = 64 * 1024;

export async function jsonBody<T = Record<string, unknown>>(req: Request, maxBytes = MAX_JSON_BYTES): Promise<T> {
  const ct = req.headers.get("content-type")?.toLowerCase() ?? "";
  if (!ct.includes("application/json")) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json");
  }
  const lenHeader = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
    throw new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
  }
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > maxBytes) {
      throw new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
    }
    const b = JSON.parse(raw);
    if (b && typeof b === "object" && !Array.isArray(b)) return b as T;
  } catch (e) {
    if (e instanceof AppError) throw e;
  }
  throw new AppError(400, "BAD_REQUEST", "Invalid request body");
}

export const searchParams = (req: Request) => new URL(req.url).searchParams;
