export type MenuPermissions = {
  bisaBuat: boolean;
  bisaBaca: boolean;
  bisaUbah: boolean;
  bisaHapus: boolean;
};

export type MenuItem = {
  kode: string;
  label: string;
  path: string;
  induk: boolean;
  izin: MenuPermissions;
};

export type ServiceIncome = {
  namaLayanan: string;
  pendapatan: number;
  jumlahBaris: number;
};

export type MethodIncome = {
  metode: string;
  pendapatan: number;
  jumlahPembayaran: number;
};

// Satu baris transaksi atau rincian piutang pada laporan harian.
export type ReportTransaction = {
  idTransaksi: number;
  nomorNota: string;
  namaPelanggan: string;
  nomorTelepon: string;
  namaLayanan: string;
  namaCabang: string;
  cabangId: number | null;
  tanggalMasuk: string;
  totalKg: number;
  totalItem: number;
  totalHarga: number;
  totalTerbayar: number;
  sisaTagihan: number;
  statusTransaksi: string;
  statusPembayaran: string;
};

// Jawaban GET /api/reports/daily. Angka ringkasan selalu dari server,
// frontend tidak menjumlah ulang.
export type DailyReport = {
  tanggal: string;
  cabangId: number | null;
  namaCabang: string;
  jumlahTransaksi: number;
  totalPesanan: number;
  totalKg: number;
  totalItem: number;
  pendapatan: number;
  pendapatanTampil: string;
  pendapatanPerLayanan: ServiceIncome[];
  pendapatanPerMetode: MethodIncome[];
  totalPiutang: number;
  totalPiutangTampil: string;
  piutangDp: number;
  piutangBelumDibayar: number;
  jumlahPiutang: number;
  jumlahPiutangDp: number;
  jumlahPiutangBelumDibayar: number;
  rincianPiutang: ReportTransaction[];
  transaksi: ReportTransaction[];
  siapBelumDiambil: number;
};

// Item GET /api/transactions?tanggal=yyyy-MM-dd.
export type TransactionListItem = {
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
  statusTransaksi: string;
  statusPembayaran: string;
  tahapProses?: string;
  namaLayanan?: string;
  cabangId: number | null;
  namaCabang: string;
  totalKg: number;
  totalItem: number;
  prosesPengerjaan: {
    tahap: string;
    waktuMulai: string | null;
    waktuSelesai: string | null;
  }[];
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

export type TransactionPayment = {
  idPembayaran: number;
  tanggalBayar: string;
  jumlahBayar: number;
  metode: string;
  skema: string;
  statusPembayaran: string;
};

export type TransactionStatusHistory = {
  statusLama: string;
  statusBaru: string;
  pegawai: string;
  catatan: string;
  dibuatPada: string;
};

// Jawaban GET /api/transactions/{id}: daftar transaksi ditambah detail,
// pembayaran, riwayat status, dan proses pengerjaan.
export type TransactionDetail = TransactionListItem & {
  detail: TransactionDetailLine[];
  pembayaran: TransactionPayment[];
  riwayatStatus?: TransactionStatusHistory[];
};
