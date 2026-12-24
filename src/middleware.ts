import { NextResponse, type NextRequest } from "next/server";

// Cheap first gate only (cookie present). Real session + role checks happen server-side in layouts/APIs.
export function middleware(req: NextRequest) {
  if (!req.cookies.get("cs_session")?.value) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
export const config = { matcher: ["/student/:path*", "/warden/:path*", "/admin/:path*"] };
