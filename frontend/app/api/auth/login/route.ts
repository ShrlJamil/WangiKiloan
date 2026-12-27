import { NextResponse } from "next/server";
import { apiBaseUrl, TOKEN_COOKIE_NAME } from "../../../../lib/server";
import type { ItemMenu } from "../../../../lib/types";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const response = await fetch(`${apiBaseUrl()}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({ pesan: "Login gagal" }));
  if (!response.ok) {
    return NextResponse.json(
      { pesan: data.pesan ?? "Nama pengguna atau kata sandi salah" },
      { status: response.status },
    );
  }

  let destination = "/transaksi";
  try {
    const menuRes = await fetch(`${apiBaseUrl()}/api/menu`, {
      headers: { Authorization: `Bearer ${data.token}` },
      cache: "no-store",
    });
    if (menuRes.ok) {
      const menu = (await menuRes.json()) as { data: ItemMenu[] };
      if (menu.data[0]?.path) destination = menu.data[0].path;
    }
  } catch {
    // Tujuan bawaan tetap dipakai.
  }

  const result = NextResponse.json({ pegawai: data.pegawai, tujuan: destination });
  result.cookies.set(TOKEN_COOKIE_NAME, data.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 8 * 60 * 60,
  });
  return result;
}
