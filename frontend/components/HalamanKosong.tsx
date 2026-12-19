import type { ReactNode } from "react";

export function KepalaHalaman({
  judul,
  aksi,
}: {
  judul: string;
  aksi?: ReactNode;
}) {
  return (
    <div className="page-header">
      <h1>{judul}</h1>
      {aksi}
    </div>
  );
}

export function KartuKosong({ children }: { children: ReactNode }) {
  return <section className="panel kartu-kosong">{children}</section>;
}

// Placeholder halaman menu. Ganti isi komponen halaman dengan tampilan
// fitur aslinya, ambil data lewat /api/proxy/... sesuai docs/api.md.
export default function HalamanKosong({ judul }: { judul: string }) {
  return (
    <>
      <KepalaHalaman judul={judul} />
      <KartuKosong>
        <p>Halaman {judul} siap diisi.</p>
      </KartuKosong>
    </>
  );
}
