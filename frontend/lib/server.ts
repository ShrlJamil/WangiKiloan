import { cookies } from "next/headers";
import { cache } from "react";
import type { Branch, ItemMenu, Employee } from "./types";

export const TOKEN_COOKIE_NAME = "wk_token";

export function apiBaseUrl(): string {
  return (
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:8080"
  );
}

export async function getToken(): Promise<string | undefined> {
  return (await cookies()).get(TOKEN_COOKIE_NAME)?.value;
}

export const serverApi = cache(async function serverApi<T>(path: string): Promise<T | null> {
  const token = await getToken();
  if (!token) return null;
  try {
    const response = await fetch(`${apiBaseUrl()}${path}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
});

export async function getMenu(): Promise<ItemMenu[]> {
  const result = await serverApi<{ data: ItemMenu[] }>("/api/menu");
  return result?.data ?? [];
}

export async function getProfile(): Promise<Employee | null> {
  return serverApi<Employee>("/api/auth/me");
}

export async function getBranches(): Promise<Branch[]> {
  // Diambil sejajar dengan profil dan menu supaya tidak waterfall.
  // Backend tetap menegakkan hak cabang, pemanggil membuang hasilnya
  // bila menu cabang tidak ada di paket atau peran pengguna.
  const result = await serverApi<{ data: Branch[] }>("/api/branches");
  return result?.data ?? [];
}

export async function getConfig(): Promise<Record<string, unknown> | null> {
  return serverApi<Record<string, unknown>>("/api/config");
}

// Mengambil data awal beberapa endpoint daftar di server, sejajar,
// untuk ditanam ke cache klien lewat InitialDataCache. Endpoint yang
// gagal atau tidak berizin menghasilkan null dan halaman mengambil
// sendiri seperti biasa, backend tetap penegak hak akses.
export async function getInitialEntries(
  endpoints: [string, string][],
): Promise<[string, unknown][]> {
  const results = await Promise.all(
    endpoints.map(async ([clientUrl, apiPath]) => {
      const data = await serverApi<unknown>(apiPath);
      return [clientUrl, data] as [string, unknown];
    }),
  );
  return results.filter(([, data]) => data !== null);
}
