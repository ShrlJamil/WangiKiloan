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
    },
    body: hasBody ? await request.text() : undefined,
    cache: "no-store",
  });
  const text = await response.text();
  return new NextResponse(text, {
    status: response.status,
    headers: { "Content-Type": "application/json" },
  });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
