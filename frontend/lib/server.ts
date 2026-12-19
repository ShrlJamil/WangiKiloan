import { cookies } from "next/headers";
import { cache } from "react";
import type { Cabang, ItemMenu, Pegawai } from "./tipe";

export const NAMA_COOKIE_TOKEN = "wk_token";

export function basisApi(): string {
  return (
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:8080"
  );
}

export async function ambilToken(): Promise<string | undefined> {
  return (await cookies()).get(NAMA_COOKIE_TOKEN)?.value;
}

export const apiServer = cache(async function apiServer<T>(path: string): Promise<T | null> {
  const token = await ambilToken();
  if (!token) return null;
  try {
    const respons = await fetch(`${basisApi()}${path}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!respons.ok) return null;
    return (await respons.json()) as T;
  } catch {
    return null;
  }
});

export async function ambilMenu(): Promise<ItemMenu[]> {
  const hasil = await apiServer<{ data: ItemMenu[] }>("/api/menu");
  return hasil?.data ?? [];
}

export async function ambilProfil(): Promise<Pegawai | null> {
  return apiServer<Pegawai>("/api/auth/me");
}

export async function ambilCabang(): Promise<Cabang[]> {
  // Diambil sejajar dengan profil dan menu supaya tidak waterfall.
  // Backend tetap menegakkan hak cabang, pemanggil membuang hasilnya
  // bila menu cabang tidak ada di paket atau peran pengguna.
  const hasil = await apiServer<{ data: Cabang[] }>("/api/branches");
  return hasil?.data ?? [];
}
