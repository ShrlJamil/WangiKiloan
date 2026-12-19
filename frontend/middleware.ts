import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(permintaan: NextRequest) {
  const token = permintaan.cookies.get("wk_token")?.value;
  const { pathname } = permintaan.nextUrl;
  if (!token && pathname !== "/login") {
    return NextResponse.redirect(new URL("/login", permintaan.url));
  }
  if (token && pathname === "/login") {
    return NextResponse.redirect(new URL("/", permintaan.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.svg|icon.svg|api/auth/login).*)"],
};
