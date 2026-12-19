import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { basisApi, NAMA_COOKIE_TOKEN } from "../../../../lib/server";

// Proxy generik untuk tim frontend: fetch("/api/proxy/transactions")
// diteruskan ke backend /api/transactions dengan token dari cookie httpOnly.
async function teruskan(
  permintaan: Request,
  konteks: { params: Promise<{ path: string[] }> },
) {
  const token = (await cookies()).get(NAMA_COOKIE_TOKEN)?.value;
  if (!token) {
    return NextResponse.json({ pesan: "belum masuk" }, { status: 401 });
  }
  const { path } = await konteks.params;
  const url = new URL(permintaan.url);
  const tujuan = `${basisApi()}/api/${path.join("/")}${url.search}`;
  const punyaBadan = !["GET", "HEAD"].includes(permintaan.method);
  const respons = await fetch(tujuan, {
    method: permintaan.method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: punyaBadan ? await permintaan.text() : undefined,
    cache: "no-store",
  });
  const teks = await respons.text();
  return new NextResponse(teks, {
    status: respons.status,
    headers: { "Content-Type": "application/json" },
  });
}

export const GET = teruskan;
export const POST = teruskan;
export const PUT = teruskan;
export const PATCH = teruskan;
export const DELETE = teruskan;
