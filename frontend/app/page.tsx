type KonfigurasiProduk = {
  product: string;
  totalFitur: number;
  fiturWajib: string[];
  fiturOpsional: Record<string, boolean | string>;
  skemaPembayaran: string;
};

async function ambilKonfigurasi(): Promise<KonfigurasiProduk | null> {
  const basis =
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:8080";
  try {
    const respons = await fetch(`${basis}/api/config`, {
      cache: "no-store",
    });
    if (!respons.ok) return null;
    return (await respons.json()) as KonfigurasiProduk;
  } catch {
    return null;
  }
}

export default async function HalamanUtama() {
  const konfigurasi = await ambilKonfigurasi();
  const fiturAktif = konfigurasi
    ? Object.entries(konfigurasi.fiturOpsional)
        .filter(([, nilai]) => nilai === true)
        .map(([nama]) => nama)
    : [];

  return (
    <main className="kerangka">
      <aside className="sidebar">
        <p className="merek">WangiKiloan</p>
        <nav>
          <span className="menu-aktif">Ringkasan</span>
          <span>Transaksi</span>
          <span>Pelanggan</span>
          <span>Layanan</span>
          <span>Laporan</span>
        </nav>
      </aside>
      <section className="isi">
        <h1>{konfigurasi?.product ?? "Backend belum terjangkau"}</h1>
        {konfigurasi ? (
          <>
            <p className="ringkasan">
              Konfigurasi aktif memuat {konfigurasi.totalFitur} fitur dengan
              skema pembayaran {konfigurasi.skemaPembayaran}.
            </p>
            <div className="kartu">
              <h2>Fitur opsional aktif</h2>
              {fiturAktif.length > 0 ? (
                <ul>
                  {fiturAktif.map((nama) => (
                    <li key={nama}>{nama}</li>
                  ))}
                </ul>
              ) : (
                <p>Tidak ada fitur opsional pada konfigurasi ini.</p>
              )}
            </div>
          </>
        ) : (
          <p className="ringkasan">
            Frontend jalan, tetapi endpoint konfigurasi backend belum bisa
            dihubungi.
          </p>
        )}
      </section>
    </main>
  );
}
