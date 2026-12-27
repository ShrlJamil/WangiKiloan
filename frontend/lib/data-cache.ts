// Cache data tabel klien pola stale-while-revalidate. Halaman tabel
// mengambil data lewat fetch /api/proxy sesudah mount; tanpa cache,
// tiap pindah menu membayar latensi jaringan penuh dan tabel terlihat
// Memuat data. Di sini GET JSON yang berhasil disimpan per URL:
// kunjungan ulang dalam masa segar tampil seketika tanpa jaringan,
// sesudah itu data lama tampil dulu sambil revalidasi di latar.
// Mutasi yang berhasil mengosongkan cache supaya data sesudah ubah
// tidak basi. Backend tetap penegak hak akses yang sebenarnya.

type CachedResponse = {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
  storedAt: number;
};

const FRESH_MS = 30_000;
const STALE_MS = 5 * 60_000;
const cache = new Map<string, CachedResponse>();
const inflight = new Map<string, Promise<CachedResponse>>();

function toResponse(cached: CachedResponse): Response {
  return new Response(cached.body, {
    status: cached.status,
    statusText: cached.statusText,
    headers: cached.headers,
  });
}

export function invalidateDataCache(): void {
  cache.clear();
}

// Menanam data awal dari server component ke cache klien. Halaman
// daftar mengambil datanya di server bersamaan layout, lalu fetch
// pertama halaman membaca cache ini tanpa perjalanan jaringan lagi.
export function primeDataCache(url: string, data: unknown): void {
  if (data === null || data === undefined) return;
  cache.set(url, {
    status: 200,
    statusText: "OK",
    headers: [["content-type", "application/json"]],
    body: JSON.stringify(data),
    storedAt: Date.now(),
  });
}

async function fetchAndStore(
  url: string,
  init: RequestInit | undefined,
  originalFetch: typeof fetch,
): Promise<CachedResponse> {
  const existing = inflight.get(url);
  if (existing) return existing;
  const promise = (async (): Promise<CachedResponse> => {
    const response = await originalFetch(url, { ...init, cache: "no-store" });
    const body = await response.text();
    const cached: CachedResponse = {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers.entries()],
      body,
      storedAt: Date.now(),
    };
    const contentType = response.headers.get("content-type") ?? "";
    if (response.ok && contentType.includes("application/json")) {
      cache.set(url, cached);
    }
    return cached;
  })();
  inflight.set(url, promise);
  try {
    return await promise;
  } finally {
    if (inflight.get(url) === promise) inflight.delete(url);
  }
}

function isCacheableGet(url: string): boolean {
  if (!url.startsWith("/api/proxy/")) return false;
  // Nota, lampiran, dan ekspor selalu segar: jumlah cetak dan berkas
  // biner tidak boleh disajikan dari cache.
  if (url.includes("/receipt") || url.includes("/attachments")) return false;
  if (url.includes("/export")) return false;
  return true;
}

let installed = false;

export function installDataCache(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.pathname + input.search
          : new URL(input.url).pathname + new URL(input.url).search;
    const method = (
      init?.method ??
      (input instanceof Request ? input.method : "GET")
    ).toUpperCase();

    if (method === "GET" && isCacheableGet(url)) {
      const hit = cache.get(url);
      if (hit) {
        const age = Date.now() - hit.storedAt;
        if (age < FRESH_MS) return toResponse(hit);
        if (age < STALE_MS) {
          // Tampil seketika dari cache, segarkan di latar untuk
          // kunjungan berikutnya.
          void fetchAndStore(url, undefined, originalFetch).catch(() => {});
          return toResponse(hit);
        }
      }
      return toResponse(await fetchAndStore(url, init, originalFetch));
    }

    const response = await originalFetch(input, init);
    if (
      method !== "GET" &&
      response.ok &&
      (url.startsWith("/api/proxy/") || url.startsWith("/api/auth/"))
    ) {
      invalidateDataCache();
    }
    return response;
  };
}

// Endpoint daftar utama per menu, dipanaskan saat hover atau fokus
// menu supaya data sudah di cache sebelum klik selesai.
const menuDataEndpoints: Record<string, string[]> = {
  "/transaksi": ["/api/proxy/transactions?limit=100"],
  "/pengambilan": [
    "/api/proxy/transactions?status=SIAP_DIAMBIL&limit=100",
    "/api/proxy/transactions?limit=100",
    "/api/proxy/transactions?status=SUDAH_DIAMBIL&limit=100",
  ],
  "/pelanggan": ["/api/proxy/customers"],
  "/layanan": ["/api/proxy/services"],
  "/antar-jemput": ["/api/proxy/deliveries", "/api/proxy/deliveries/couriers"],
  "/pengingat": ["/api/proxy/reminders"],
  "/promo": ["/api/proxy/promotions"],
  "/langganan": ["/api/proxy/subscriptions", "/api/proxy/subscriptions/packages"],
  "/loyalitas": ["/api/proxy/loyalty", "/api/proxy/loyalty/history"],
  "/pegawai": ["/api/proxy/users"],
  
  "/cabang": ["/api/proxy/branches"],
  "/stok": ["/api/proxy/inventory", "/api/proxy/inventory/movements"],
  "/pengaturan": ["/api/proxy/pengaturan"],
  "/pengaturan/peran-menu": ["/api/proxy/role-menus"],
  "/pengaturan/audit": ["/api/proxy/audit-logs?limit=10&offset=0", "/api/proxy/users"],
};

export function prefetchMenuData(path: string): void {
  if (path === "/absensi") {
    const today = new Date();
    const tanggal = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    void fetch(`/api/proxy/attendance?tanggal=${tanggal}`, {
      cache: "no-store",
    }).catch(() => {});
    return;
  }
  const endpoints = menuDataEndpoints[path];
  if (!endpoints) return;
  for (const url of endpoints) {
    void fetch(url, { cache: "no-store" }).catch(() => {});
  }
}
