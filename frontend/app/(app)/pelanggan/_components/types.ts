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
  alamatUtamaDetail: Address | null;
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
  provinsiNama?: string;
  induk?: string;
  data?: WilayahItem[];
};

export type PageStatus = "loading" | "ready" | "denied" | "error";

export type SubscriptionSaldoRow = {
  idSaldo: number;
  idPaket: number;
  namaPaket: string;
  sisaSaldo: number;
  sisaKuotaKg: number;
  tanggalMulai: string;
  tanggalBerakhir: string;
  masihBerlaku: boolean;
};

export type SubscriptionMutation = {
  idMutasi: number;
  idSaldo: number;
  jenis: string;
  perubahanSaldo: number;
  perubahanKuotaKg: number;
  keterangan: string;
  dibuatPada: string;
  metodePembayaran: string;
  jumlahBayar: number;
  namaPegawai: string;
  idPegawai: number | null;
};

export type SubscriptionDetail = {
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon: string;
  totalSisaSaldo: number;
  totalSisaKuotaKg: number;
  data: SubscriptionSaldoRow[];
  mutasi: SubscriptionMutation[];
};

export type SubscriptionPackage = {
  idPaket: number;
  namaPaket: string;
  hargaPaket: number;
  nilaiSaldo: number;
  kuotaKg: number;
  masaBerlakuHari: number;
  statusAktif: boolean;
  pelangganAktif?: number;
  saldoBeredar?: number;
};

export type LoyaltyHistoryItem = {
  idPoin: number;
  idPelanggan: number;
  namaPelanggan: string;
  jenis: string;
  jumlahPoin: number;
  poinBertanda: number;
  tanggal: string;
  tanggalPerolehan: string;
  idTransaksi: number | null;
  nomorNota: string | null;
};

export type LoyaltyDetail = {
  idPelanggan: number;
  namaPelanggan: string;
  nama: string;
  nomorTelepon: string;
  saldoPoin: number;
  nilaiTukar: number;
  totalPerolehan: number;
  totalPenukaran: number;
  riwayat: LoyaltyHistoryItem[];
};

export type PrepareWhatsAppResult = {
  idPesan: number;
  idTransaksi: number;
  idPelanggan: number;
  jenis: string;
  status: string;
  namaPelanggan: string;
  nomorTelepon: string;
  nomorNota: string;
  statusTransaksi: string;
  totalHarga: number;
  totalTerbayar: number;
  sisaTagihan: number;
  tautanPelacakan: string;
  pesan: string;
  isi: string;
  tautanKirim: string;
  dibuatPada: string;
  terkirimPada: string | null;
  waktuKirim: string | null;
  catatan: string;
};
