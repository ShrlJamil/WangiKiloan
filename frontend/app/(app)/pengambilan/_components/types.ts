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
  nomorTelepon: string;
  tanggalMasuk: string;
  estimasiSelesai: string;
  subtotal: number;
  nilaiDiskon: number;
  potonganPoin: number;
  ongkosAntarJemput: number;
  totalHarga: number;
  totalTerbayar: number;
  sisaTagihan: number;
  statusTransaksi: TransactionStatus;
  statusPembayaran: PaymentStatus;
  terlambat: boolean;
  cabangId?: number;
  tahapProses?: string;
  alasanPembatalan?: string;
  waktuPengambilan?: string;
  namaLayanan?: string;
  waktuSiapDiambil?: string;
};

export type StatusHistoryEntry = {
  statusLama: string;
  statusBaru: string;
  pegawai: string;
  catatan: string;
  dibuatPada: string;
};

export type TransactionDetailLine = {
  idDetail: number;
  idLayanan: number;
  namaLayanan: string;
  jenisLayanan: string;
  jumlahKg?: number;
  jumlahItem?: number;
  tarifSaatTransaksi: number;
  subtotal: number;
};

export type TransactionDetail = Transaction & {
  detail: TransactionDetailLine[];
  pembayaran: unknown[];
  prosesPengerjaan: unknown[];
  riwayatStatus: StatusHistoryEntry[];
};

export type MenuPermissions = {
  bisaBuat: boolean;
  bisaBaca: boolean;
  bisaUbah: boolean;
  bisaHapus: boolean;
};

export type MenuItem = {
  kode: string;
  label: string;
  labelPendek?: string;
  ikon: string;
  path: string;
  urutan: number;
  kodeFitur: string | null;
  indukKode: string | null;
  induk: boolean;
  izin: MenuPermissions;
};

export type AppConfig = {
  product: string;
  totalFitur: number;
  fiturWajib: string[];
  fiturOpsional: Record<string, boolean | string>;
  skemaPembayaran: string;
};

export type PaymentMethod = "TUNAI" | "TRANSFER" | "QRIS";

export type PaymentPayload = {
  metode: PaymentMethod;
  jumlahBayar: number;
  uangDiterima?: number;
  namaPengirim?: string;
  bankPengirim?: string;
};

export type PaymentResponse = {
  idPembayaran: number;
  idTransaksi: number;
  tanggalBayar: string;
  jumlahBayar: number;
  metode: PaymentMethod;
  skema: string;
  totalTerbayar: number;
  sisaTagihan: number;
  statusPembayaran: PaymentStatus;
  lampiranId: number | null;
  uangDiterima?: number;
  kembalian?: number;
};

export type PaymentSubmitResult = {
  ok: boolean;
  message?: string;
};

export type PickupSubmitResult = {
  ok: boolean;
  message?: string;
};
