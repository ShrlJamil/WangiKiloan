// Label aksi dan entitas mengikuti nilai yang dicatat backend di
// log_audit (lihat ringkasanAudit pada backend/core/modular.go).
export const AKSI_LABEL: Record<string, string> = {
  BUAT: "Buat",
  UBAH: "Ubah",
  HAPUS: "Hapus",
  RESET: "Reset",
  LOGIN: "Login",
  LOGOUT: "Logout",
  JADIKAN_PUSAT: "Jadikan Pusat",
  BATAL: "Batal",
  SETUJUI: "Setujui",
};

export const ENTITAS_LABEL: Record<string, string> = {
  api: "API",
  pegawai: "Pegawai",
  peran_menu: "Checklist Peran",
  pengaturan: "Pengaturan",
  cabang: "Cabang",
  transaksi: "Transaksi",
  pelanggan: "Pelanggan",
  layanan: "Layanan",
  promo: "Promo",
  voucher: "Voucher",
  paket_langganan: "Paket Langganan",
  stok_bahan: "Stok Bahan",
  absensi: "Absensi",
  jadwal_antar_jemput: "Jadwal Antar Jemput",
  lampiran: "Lampiran",
};

function rapikanKode(kode: string): string {
  return kode
    .split(/[_-]+/)
    .filter(Boolean)
    .map((bagian) => bagian.charAt(0).toUpperCase() + bagian.slice(1).toLowerCase())
    .join(" ");
}

export function aksiLabel(aksi: string): string {
  return AKSI_LABEL[aksi] ?? (rapikanKode(aksi) || "-");
}

export function entitasLabel(entitas: string): string {
  return ENTITAS_LABEL[entitas] ?? (rapikanKode(entitas) || "-");
}

// Kolom entitas menampilkan label dan id dalam satu teks, misalnya
// "Checklist Peran Kasir" atau "Transaksi PST-20261219-004".
export function entitasTampil(entitas: string, entitasId: string): string {
  const label = entitasLabel(entitas);
  if (!entitasId) return label;
  const id = /^[A-Z_]+$/.test(entitasId)
    ? entitasId
        .split("_")
        .map((bagian) => bagian.charAt(0) + bagian.slice(1).toLowerCase())
        .join(" ")
    : entitasId;
  return `${label} ${id}`;
}

// Pill aksi memakai warna solid dari token globals.css, tanpa gradien.
export function aksiBadgeClass(aksi: string): string {
  switch (aksi) {
    case "BUAT":
    case "SETUJUI":
      return "badge badge-green";
    case "UBAH":
      return "badge badge-blue";
    case "HAPUS":
    case "BATAL":
      return "badge badge-red";
    case "RESET":
    case "JADIKAN_PUSAT":
      return "badge badge-amber";
    default:
      return "badge badge-gray";
  }
}

export const AKSI_OPTIONS = Object.keys(AKSI_LABEL).map((value) => ({
  value,
  label: AKSI_LABEL[value],
}));
