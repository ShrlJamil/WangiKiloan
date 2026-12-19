import { KepalaHalaman, KartuKosong } from "../../../components/HalamanKosong";
import { ambilProfil } from "../../../lib/server";
import { labelPeran } from "../../../lib/tipe";

// Halaman profil pegawai yang sedang masuk, data dari /api/auth/me.
export default async function Halaman() {
  const pegawai = await ambilProfil();
  if (!pegawai) {
    return (
      <>
        <KepalaHalaman judul="Profil" />
        <KartuKosong>
          <p>Profil tidak tersedia, coba masuk kembali.</p>
        </KartuKosong>
      </>
    );
  }
  const peran =
    pegawai.daftarPeran.map((p) => labelPeran[p] ?? p).join(", ") ||
    labelPeran[pegawai.peran] ||
    pegawai.peran;
  const baris: [string, string][] = [
    ["Nama", pegawai.nama],
    ["Username", pegawai.username],
    ["Peran", peran],
    ["Jabatan", pegawai.jabatan || "-"],
    ["Nomor telepon", pegawai.nomorTelepon || "-"],
    ["Status", pegawai.statusAktif ? "Aktif" : "Nonaktif"],
  ];
  return (
    <>
      <KepalaHalaman judul="Profil" />
      <section className="panel profil-kartu">
        <dl>
          {baris.map(([label, nilai]) => (
            <div key={label} className="profil-baris">
              <dt>{label}</dt>
              <dd>{nilai}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
