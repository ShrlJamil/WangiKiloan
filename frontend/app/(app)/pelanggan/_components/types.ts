export type MenuPermissions = {
  bisaBuat: boolean;
  bisaBaca: boolean;
  bisaUbah: boolean;
  bisaHapus: boolean;
};

export type MenuItem = {
  kode: string;
  izin: MenuPermissions;
};

export type AppConfig = {
  product: string;
  fiturOpsional?: Record<string, boolean | string>;
};

export type Customer = {
  idPelanggan: number;
  nama: string;
  nomorTelepon: string;
  alamat: string;
  catatan: string;
  tanggalDaftar: string;
  alamatUtama: string;
  namaPaketAktif: string;
  sisaSaldo: number;
  sisaKuotaKg: number;
  saldoPoin: number;
  jumlahPesanan: number;
};

export type Address = {
  idAlamat: number;
  pelangganId: number;
  label: string;
  jalan: string;
  kampung: string;
  rt: string;
  rw: string;
  patokan: string;
  kodePos: string;
  desaKode: string | null;
  wilayah: string;
  luarWilayah: boolean;
  tautanPeta: string;
  utama: boolean;
  aktif: boolean;
  teksLengkap: string;
};

export type CustomerTransaction = {
  idTransaksi: number;
  nomorNota: string;
  tanggalMasuk: string;
  estimasiSelesai: string;
  totalHarga: number;
  totalTerbayar: number;
  sisaTagihan: number;
  statusTransaksi: string;
  statusPembayaran: string;
  namaLayanan?: string;
  totalKg?: number;
  totalItem?: number;
  waktuSiapDiambil?: string;
  waktuPengambilan?: string;
};

export type WilayahItem = {
  kode: string;
  nama: string;
  tingkat: string;
  kodeInduk: string | null;
};

export type WilayahResponse = {
  provinsiKode?: string;
  induk?: string;
  data?: WilayahItem[];
};

export type PageStatus = "loading" | "ready" | "denied" | "error";
