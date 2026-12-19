import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { basisApi, NAMA_COOKIE_TOKEN } from "../../../../lib/server";

export async function POST() {
  const token = (await cookies()).get(NAMA_COOKIE_TOKEN)?.value;
  if (token) {
    await fetch(`${basisApi()}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }).catch(() => undefined);
  }
  const keluar = NextResponse.json({ pesan: "berhasil keluar" });
  keluar.cookies.set(NAMA_COOKIE_TOKEN, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return keluar;
}
