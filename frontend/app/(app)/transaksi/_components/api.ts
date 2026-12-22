"use client";

import { useCallback, useRef } from "react";
import { useRouter } from "next/navigation";

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; pesan: string };

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

// Badan galat backend selalu {"pesan": "..."}: tampilkan apa adanya.
export function pesanOf(payload: unknown, fallback: string): string {
  if (isRecord(payload) && typeof payload.pesan === "string" && payload.pesan.trim()) {
    return payload.pesan;
  }
  return fallback;
}

export function useApi() {
  const router = useRouter();
  const redirectingRef = useRef(false);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout supaya middleware tidak
    // memantulkan /login kembali ke halaman aplikasi.
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  const apiFetch = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<ApiResult<T>> => {
      try {
        const res = await fetch(path, { cache: "no-store", ...init });
        if (res.status === 401) {
          redirectToLogin();
          return { ok: false, status: 401, pesan: "Sesi berakhir." };
        }
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, status: res.status, pesan: pesanOf(payload, "Permintaan gagal.") };
        }
        return { ok: true, data: payload as T };
      } catch {
        return { ok: false, status: 0, pesan: "Server belum bisa dihubungi. Coba lagi." };
      }
    },
    [redirectToLogin],
  );

  const apiGet = useCallback(
    <T,>(path: string) => apiFetch<T>(path),
    [apiFetch],
  );

  const apiSend = useCallback(
    <T,>(path: string, method: string, body?: unknown) =>
      apiFetch<T>(path, {
        method,
        headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
    [apiFetch],
  );

  return { apiFetch, apiGet, apiSend, redirectToLogin };
}
