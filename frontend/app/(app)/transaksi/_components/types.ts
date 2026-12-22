export type MenuPermissions = {
  bisaBuat: boolean;
  bisaBaca: boolean;
  bisaUbah: boolean;
  bisaHapus: boolean;
};

export type MenuItem = { kode: string; izin: MenuPermissions };

export type AppConfig = {
  product: string;
  totalFitur: number;
  fiturWajib: string[];
  fiturOpsional: Record<string, boolean | string>;
  skemaPembayaran: string;
};

export type CustomerOption = {
  idPelanggan: number;
  nama: string;
  nomorTelepon: string;
};

export type ServiceOption = {
  idLayanan: number;
  kodeLayanan: string;
  namaLayanan: string;
  jenisLayanan: "KILOAN" | "SATUAN";
  tarifPerKg: number;
  tarifPerItem: number;
  tarif: number;
  durasiJam: number;
  statusAktif: boolean;
};

export type TransactionStatus =
  | "DITERIMA"
  | "DIPROSES"
  | "SIAP_DIAMBIL"
  | "SUDAH_DIAMBIL"
  | "DIBATALKAN";

export type PaymentStatus = "BELUM_LUNAS" | "DP" | "LUNAS";

export type Transaction = {
  idTransaksi: number;
  nomorNota: string;
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon?: string;
  tanggalMasuk: string;
  estimasiSelesai: string;
  subtotal: number;
  nilaiDiskon: number;
  potonganPoin: number;
  ongkosAntarJemput: number;
  totalHarga: number;
  totalTerbayar: number;
  sisaTagihan: number;
  statusTransaksi: TransactionStatus | string;
  statusPembayaran: PaymentStatus | string;
  tahapProses?: string;
  terlambat?: boolean;
  namaLayanan?: string;
  waktuSiapDiambil?: string;
  waktuPengambilan?: string;
  cabangId?: number;
  tokenPelacakan?: string;
  tautanPelacakan?: string;
};

export type TransactionLine = {
  idDetail?: number;
  layananId?: number;
  idLayanan?: number;
  namaLayanan: string;
  jenisLayanan?: "KILOAN" | "SATUAN";
  beratKg?: number;
  jumlahKg?: number;
  jumlahItem?: number;
  quantity?: number;
  tarifSaatTransaksi: number;
  subtotal: number;
};

export type TransactionPayment = {
  idPembayaran: number;
  tanggalBayar: string;
  jumlahBayar: number;
  metode: string;
  skema?: string;
  uangDiterima?: number;
  kembalian?: number;
  namaPengirim?: string;
  bankPengirim?: string;
  lampiranId?: number | null;
  statusPembayaran?: string;
  totalTerbayar?: number;
  sisaTagihan?: number;
};

export type ProcessStep = {
  tahap: string;
  waktuMulai?: string;
  waktuSelesai?: string;
};

export type StatusHistory = {
  status?: string;
  tahap?: string;
  waktu?: string;
  catatan?: string;
};

export type TransactionDetail = Transaction & {
  detail?: TransactionLine[];
  pembayaran?: TransactionPayment[];
  prosesPengerjaan?: ProcessStep[];
  riwayatStatus?: StatusHistory[];
  alasanPembatalan?: string;
};

export type PaymentPayload = {
  metode: "TUNAI" | "TRANSFER" | "QRIS" | "SALDO";
  jumlahBayar?: number;
  uangDiterima?: number;
  namaPengirim?: string;
  bankPengirim?: string;
  saldoId?: number;
  skema?: string;
  lampiranId?: number;
};

export type ReceiptData = {
  namaGerai: string;
  nomorNota: string;
  tanggalMasuk: string;
  namaPelanggan: string;
  rincian?: Array<{
    namaLayanan: string;
    jenisLayanan?: string;
    jumlah?: number;
    beratKg?: number;
    tarif?: number;
    subtotal: number;
  }>;
  itemPakaian?: Array<{ namaItem: string; jumlah: number; keterangan?: string }>;
  subtotal: number;
  nilaiDiskon: number;
  potonganPoin: number;
  ongkosAntarJemput: number;
  totalHarga: number;
  totalHargaTampil?: string;
  sisaTagihan: number;
  estimasiSelesai: string;
  statusPembayaran: string;
  jumlahRangkap: number;
  salinan: string[];
  cetakUlang: boolean;
  jumlahCetak: number;
};


