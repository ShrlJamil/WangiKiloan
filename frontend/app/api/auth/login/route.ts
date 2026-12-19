import { NextResponse } from "next/server";
import { basisApi, NAMA_COOKIE_TOKEN } from "../../../../lib/server";
import type { ItemMenu } from "../../../../lib/tipe";

export async function POST(permintaan: Request) {
  const badan = await permintaan.json().catch(() => ({}));
  const respons = await fetch(`${basisApi()}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(badan),
    cache: "no-store",
  });
  const data = await respons.json().catch(() => ({ pesan: "Login gagal" }));
  if (!respons.ok) {
    return NextResponse.json(
      { pesan: data.pesan ?? "Username atau kata sandi salah" },
      { status: respons.status },
    );
  }

  let tujuan = "/transaksi";
  try {
    const menuRes = await fetch(`${basisApi()}/api/menu`, {
      headers: { Authorization: `Bearer ${data.token}` },
      cache: "no-store",
    });
    if (menuRes.ok) {
      const menu = (await menuRes.json()) as { data: ItemMenu[] };
      if (menu.data[0]?.path) tujuan = menu.data[0].path;
    }
  } catch {
    // Tujuan bawaan tetap dipakai.
  }

  const keluar = NextResponse.json({ pegawai: data.pegawai, tujuan });
  keluar.cookies.set(NAMA_COOKIE_TOKEN, data.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 8 * 60 * 60,
  });
  return keluar;
}
