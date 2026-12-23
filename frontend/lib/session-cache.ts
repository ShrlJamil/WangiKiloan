// Cache sesi klien untuk data kerangka yang sama di semua halaman:
// menu, konfigurasi paket, profil, dan daftar cabang. Layout server
// sudah mengambilnya sekali, halaman tidak perlu mengambil ulang lewat
// proxy setiap pindah menu. Umur 30 detik sama dengan staleTimes
// router, backend tetap penegak hak akses yang sebenarnya.

type CachedResponse = {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
};

type Entry = {
  expiresAt: number;
  promise: Promise<CachedResponse>;
};

const TTL_MS = 30_000;
const entries = new Map<string, Entry>();

function toResponse(cached: CachedResponse): Response {
  return new Response(cached.body, {
    status: cached.status,
    statusText: cached.statusText,
    headers: cached.headers,
  });
}

export function primeSessionCache(url: string, data: unknown): void {
  entries.set(url, {
    expiresAt: Date.now() + TTL_MS,
    promise: Promise.resolve({
      status: 200,
      statusText: "OK",
      headers: [["content-type", "application/json"]],
      body: JSON.stringify(data),
    }),
  });
}

export function invalidateSessionCache(url?: string): void {
  if (url) entries.delete(url);
  else entries.clear();
}

export async function cachedSessionFetch(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  if (init?.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const existing = entries.get(url);
  if (existing && existing.expiresAt > Date.now()) {
    return toResponse(await existing.promise);
  }
  let promise!: Promise<CachedResponse>;
  promise = (async (): Promise<CachedResponse> => {
    const response = await fetch(url, { cache: "no-store" });
    const body = await response.text();
    const cached: CachedResponse = {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers.entries()],
      body,
    };
    if (!response.ok) {
      // Galat tidak disimpan lama, percobaan berikutnya mengambil segar.
      const entry = entries.get(url);
      if (entry && entry.promise === promise) entries.delete(url);
    }
    return cached;
  })();
  entries.set(url, { expiresAt: Date.now() + TTL_MS, promise });
  try {
    return toResponse(await promise);
  } catch (error) {
    const entry = entries.get(url);
    if (entry && entry.promise === promise) entries.delete(url);
    throw error;
  }
}
