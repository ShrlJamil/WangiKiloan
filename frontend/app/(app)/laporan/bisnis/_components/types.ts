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
  fiturOpsional?: Record<string, boolean | string>;
};

export type BranchOption = {
  idCabang: number;
  namaCabang: string;
  statusAktif?: boolean;
};

export type AccessStatus =
  | "loading"
  | "ready"
  | "inactive"
  | "denied"
  | "error";

// Bentuk respons GET /api/reports/analytics.
export type AnalyticsDailyPoint = {
  tanggal: string;
  pendapatan: number;
  jumlahTransaksi: number;
  pelangganBaru: number;
};

export type AnalyticsMethod = {
  metode: string;
  label: string;
  jumlahPembayaran: number;
  jumlahTransaksi: number;
  pendapatan: number;
};

export type AnalyticsService = {
  namaLayanan: string;
  jumlahBaris: number;
  totalKg: number;
  beratKg: number;
  totalItem: number;
  jumlahItem: number;
  pendapatan: number;
};

export type AnalyticsBranch = {
  namaCabang: string;
  jumlahTransaksi: number;
  pendapatan: number;
};

export type AnalyticsPromo = {
  namaPromo: string;
  jumlahTerpakai: number;
  totalPotongan: number;
};

export type AnalyticsSubscription = {
  pelangganBerlangganan: number;
  saldoBeredar: number;
  pemakaianSaldo: number;
};

export type AnalyticsResponse = {
  dari: string;
  sampai: string;
  cabangId: number | null;
  namaCabang: string;
  pendapatan: number;
  pendapatanTampil: string;
  jumlahTransaksi: number;
  rataRataNilaiTransaksi: number;
  rataRataTransaksi: number;
  rataRataNilaiTransaksiTampil: string;
  pelangganBaru: number;
  totalKg: number;
  totalItem: number;
  deretHarian: AnalyticsDailyPoint[];
  pendapatanPerHari?: AnalyticsDailyPoint[];
  perMetodePembayaran: AnalyticsMethod[];
  metodePembayaran?: AnalyticsMethod[];
  layananTerlaris: AnalyticsService[];
  perCabang: AnalyticsBranch[];
  promoTerpakai: AnalyticsPromo[];
  jumlahVoucherTerpakai: number;
  voucherTerpakai?: number;
  potonganPromo: number;
  poinTerpakai: number;
  potonganPoin: number;
  totalPotongan: number;
  promoVoucher?: {
    jumlahVoucherTerpakai: number;
    potonganPromo: number;
    poinTerpakai: number;
    potonganPoin: number;
    totalPotongan: number;
    perPromo: AnalyticsPromo[];
  };
  langganan: AnalyticsSubscription;
  pesan?: string;
};

export type AppliedFilters = {
  dari: string;
  sampai: string;
  cabangId: string;
};
