import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { apiBaseUrl, TOKEN_COOKIE_NAME } from "../../../../lib/server";

// Proxy generik untuk tim frontend: fetch("/api/proxy/transactions")
// diteruskan ke backend /api/transactions dengan token dari cookie httpOnly.
async function forward(
  request: Request,
  konteks: { params: Promise<{ path: string[] }> },
) {
  const token = (await cookies()).get(TOKEN_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ pesan: "belum masuk" }, { status: 401 });
  }
  const { path } = await konteks.params;
  const url = new URL(request.url);
  const destination = `${apiBaseUrl()}/api/${path.join("/")}${url.search}`;
  const hasBody = !["GET", "HEAD"].includes(request.method);
  const response = await fetch(destination, {
    method: request.method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      // Asal frontend diteruskan supaya backend bisa menyusun URL
      // absolut domain pemanggil, misalnya tautan pelacakan di draf
      // WhatsApp yang harus bisa diklik pelanggan.
      Origin: request.headers.get("origin") ?? url.origin,
      "X-Forwarded-Host": request.headers.get("host") ?? url.host,
      "X-Forwarded-Proto": url.protocol.replace(":", ""),
    },
    body: hasBody ? await request.text() : undefined,
    cache: "no-store",
  });
  const body = await response.arrayBuffer();
  const headers = new Headers();
  headers.set(
    "Content-Type",
    response.headers.get("Content-Type") ?? "application/json",
  );
  const disposition = response.headers.get("Content-Disposition");
  if (disposition) headers.set("Content-Disposition", disposition);
  return new NextResponse(body, {
    status: response.status,
    headers,
  });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
