import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const token = request.cookies.get("wk_token")?.value;
  const { pathname } = request.nextUrl;
  const isPublicTracking = pathname === "/lacak" || pathname.startsWith("/lacak/");
  if (!token && pathname !== "/login" && !isPublicTracking) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (token && pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.svg|icon.svg|api/auth/login).*)"],
};
