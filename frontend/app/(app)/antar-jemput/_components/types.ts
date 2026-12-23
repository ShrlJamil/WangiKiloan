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

export type Delivery = {
  idJadwal: number;
  idTransaksi: number;
  nomorNota: string;
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon: string;
  jenis: string;
  alamat: string;
  alamatAsal: string;
  alamatTujuan: string;
  waktuJadwal: string;
  ongkos: number;
  statusJadwal: string;
  namaKurir: string;
  namaCabang: string;
  statusTransaksi: string;
  statusPembayaran: string;
  totalHarga: number;
  totalTerbayar: number;
  sisaTagihan: number;
  alamatId: number | null;
  kurirId: number | null;
  cabangId: number | null;
  desaAsalKode?: string;
  desaTujuanKode?: string;
};

export type Transaction = {
  idTransaksi: number;
  nomorNota: string;
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon: string;
  statusTransaksi: string;
  statusPembayaran: string;
  sisaTagihan: number;
  totalHarga: number;
  tanggalMasuk: string;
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

export type PegawaiOption = {
  idPegawai: number;
  nama: string;
  jabatan: string;
  statusAktif: boolean;
  daftarPeran: string[];
};

export type WilayahItem = {
  kode: string;
  nama: string;
  tingkat: string;
  kodeInduk: string | null;
};

export type WilayahResponse = {
  provinsiKode?: string;
  provinsiNama?: string;
  induk?: string;
  data?: WilayahItem[];
};

export type PageStatus = "loading" | "ready" | "denied" | "inactive" | "error";
