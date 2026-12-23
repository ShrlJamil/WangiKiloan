export type MenuPermissions = {
  bisaBuat: boolean;
  bisaBaca: boolean;
  bisaUbah: boolean;
  bisaHapus: boolean;
};

export type MenuItem = {
  kode: string;
  label?: string;
  path?: string;
  izin: MenuPermissions;
};

export type AppConfig = {
  product: string;
  totalFitur: number;
  fiturWajib: string[];
  fiturOpsional: Record<string, boolean | string>;
  skemaPembayaran: string;
};

export type Pegawai = {
  idPegawai: number;
  cabangId: number | null;
  username: string;
  nama: string;
  nomorTelepon?: string;
  jabatan?: string;
  peran?: string;
  daftarPeran?: string[];
  statusAktif?: boolean;
};

export type CustomerOption = {
  idPelanggan: number;
  nama: string;
  nomorTelepon: string;
  alamat?: string;
};

export type ServiceOption = {
  idLayanan: number;
  kodeLayanan?: string;
  namaLayanan: string;
  jenisLayanan: "KILOAN" | "SATUAN";
  tarifPerKg: number;
  tarifPerItem: number;
  tarif: number;
  durasiJam: number;
  statusAktif: boolean;
};

export type Branch = {
  idCabang: number;
  kodeCabang: string;
  namaCabang: string;
  statusAktif?: boolean;
};

export type UserOption = {
  idPegawai: number;
  nama: string;
  jabatan?: string;
  peran?: string;
  statusAktif?: boolean;
};

export type TransactionStatus =
  | "DITERIMA"
  | "DIPROSES"
  | "SIAP_DIAMBIL"
  | "SUDAH_DIAMBIL"
  | "DIBATALKAN";

export type PaymentStatus = "BELUM_LUNAS" | "DP" | "LUNAS";

export type ProcessStep = {
  tahap: string;
  waktuMulai?: string | null;
  waktuSelesai?: string | null;
};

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
  namaCabang?: string;
  totalKg?: number;
  totalItem?: number;
  prosesPengerjaan?: ProcessStep[];
  waktuSiapDiambil?: string;
  waktuPengambilan?: string;
  cabangId?: number | null;
  alasanPembatalan?: string;
  tokenPelacakan?: string;
  tautanPelacakan?: string;
};

export type RingkasanTransaksi = {
  total: number;
  diterima: number;
  diproses: number;
  dalamProses: number;
  siapDiambil: number;
  sudahDiambil: number;
  dibatalkan: number;
  belumLunas: number;
  dp: number;
  lunas: number;
  perStatus?: Record<string, number>;
  perStatusPembayaran?: Record<string, number>;
};

export type TransactionLine = {
  idDetail?: number;
  idLayanan?: number;
  namaLayanan: string;
  jenisLayanan?: "KILOAN" | "SATUAN";
  jumlahKg?: number;
  jumlahItem?: number;
  tarifSaatTransaksi: number;
  subtotal: number;
};

export type TransactionPayment = {
  idPembayaran: number;
  tanggalBayar: string;
  jumlahBayar: number;
  metode: string;
  skema?: string;
  statusPembayaran?: string;
  uangDiterima?: number;
  kembalian?: number;
  namaPengirim?: string;
  bankPengirim?: string;
  lampiranId?: number | null;
};

export type StatusHistory = {
  statusLama?: string;
  statusBaru?: string;
  pegawai?: string;
  catatan?: string;
  dibuatPada?: string;
};

export type TransactionDetail = Transaction & {
  detail?: TransactionLine[];
  pembayaran?: TransactionPayment[];
  prosesPengerjaan?: ProcessStep[];
  riwayatStatus?: StatusHistory[];
};

export type ReceiptLine = {
  namaLayanan: string;
  jenisLayanan?: string;
  tarif?: number;
  subtotal: number;
  jumlahKg?: number;
  jumlahItem?: number;
};

export type ReceiptData = {
  namaGerai: string;
  nomorNota: string;
  tanggalMasuk: string;
  namaPelanggan: string;
  rincian?: ReceiptLine[];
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

export type PaymentPayload = {
  metode: "TUNAI" | "TRANSFER" | "QRIS" | "SALDO";
  skema?: string;
  jumlahBayar?: number;
  uangDiterima?: number;
  namaPengirim?: string;
  bankPengirim?: string;
  saldoId?: number;
  lampiranId?: number;
};

export type PaymentResponse = {
  idPembayaran: number;
  jumlahBayar: number;
  uangDiterima?: number;
  kembalian?: number;
  totalTerbayar: number;
  sisaTagihan: number;
  statusPembayaran: PaymentStatus | string;
  lampiranId?: number | null;
};
