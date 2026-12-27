"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isRecord, pesanOf } from "./api";
import type { AppConfig, MenuItem, MenuPermissions, Pegawai } from "./types";
import { cachedSessionFetch } from "../../../../lib/session-cache";

export type AccessStatus = "loading" | "ready" | "denied" | "error";

// Memuat menu (izin), konfigurasi produk (fitur aktif), dan profil pegawai
// yang sedang masuk. 401 diarahkan ke login dengan menghapus sesi lama.
export function useMenuAccess(
  menuCode: string,
  initial?: {
    permissions: MenuPermissions | null;
    config: AppConfig | null;
    pegawai: Pegawai | null;
    menu: MenuItem[];
  } | null,
) {
  const router = useRouter();
  const [status, setStatus] = useState<AccessStatus>(initial ? (initial.permissions?.bisaBaca ? "ready" : "denied") : "loading");
  const [error, setError] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(initial?.permissions ?? null);
  const [config, setConfig] = useState<AppConfig | null>(initial?.config ?? null);
  const [pegawai, setPegawai] = useState<Pegawai | null>(initial?.pegawai ?? null);
  const [menu, setMenu] = useState<MenuItem[]>(initial?.menu ?? []);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const initialRef = useState(() => Boolean(initial))[0];
  useEffect(() => {
    if (initialRef && reloadKey === 0) return;
    const controller = new AbortController();
    async function load() {
      setStatus("loading");
      setError("");
      setPermissions(null);
      setConfig(null);
      try {
        const [menuRes, configRes, meRes] = await Promise.all([
          cachedSessionFetch("/api/proxy/menu", { cache: "no-store", signal: controller.signal }),
          cachedSessionFetch("/api/proxy/config", { cache: "no-store", signal: controller.signal }),
          cachedSessionFetch("/api/proxy/auth/me", { cache: "no-store", signal: controller.signal }),
        ]);
        if (menuRes.status === 401 || configRes.status === 401 || meRes.status === 401) {
          void fetch("/api/auth/logout", { method: "POST" })
            .catch(() => undefined)
            .finally(() => router.push("/login"));
          return;
        }
        const menuPayload = await menuRes.json().catch(() => ({}));
        const configPayload = configRes.ok ? await configRes.json().catch(() => null) : null;
        const mePayload = meRes.ok ? await meRes.json().catch(() => null) : null;
        if (controller.signal.aborted) return;
        if (!menuRes.ok) {
          setStatus("error");
          setError(pesanOf(menuPayload, "Halaman belum bisa dimuat. Coba lagi."));
          return;
        }
        const daftarMenu = isRecord(menuPayload) && Array.isArray(menuPayload.data) ? (menuPayload.data as MenuItem[]) : [];
        setMenu(daftarMenu);
        const item = daftarMenu.find((m) => m.kode === menuCode);
        if (!item || !item.izin?.bisaBaca) {
          setStatus("denied");
          return;
        }
        setPermissions(item.izin);
        setConfig(configPayload as AppConfig | null);
        setPegawai(mePayload as Pegawai | null);
        setStatus("ready");
      } catch {
        if (controller.signal.aborted) return;
        setStatus("error");
        setError("Server belum bisa dihubungi. Coba lagi.");
      }
    }
    void load();
    return () => controller.abort();
  }, [menuCode, reloadKey, router, initialRef]);

  return { status, error, permissions, config, pegawai, menu, reload };
}
