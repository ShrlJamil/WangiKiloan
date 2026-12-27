import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { apiBaseUrl, TOKEN_COOKIE_NAME } from "../../../../lib/server";

export async function POST() {
  const token = (await cookies()).get(TOKEN_COOKIE_NAME)?.value;
  if (token) {
    await fetch(`${apiBaseUrl()}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }).catch(() => undefined);
  }
  const result = NextResponse.json({ pesan: "berhasil result" });
  result.cookies.set(TOKEN_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return result;
}
