import type { MenuPermissions } from "../../../../lib/types";

export type LoyaltySummary = {
  totalPelanggan?: number;
  pelangganBerpoin?: number;
  totalSaldoPoin?: number;
  totalPerolehan?: number;
  totalPenukaran?: number;
  nilaiTukarTotal?: number;
};

export type LoyaltyCustomer = {
  idPelanggan: number;
  namaPelanggan: string;
  nama?: string;
  nomorTelepon: string;
  alamat?: string;
  tanggalDaftar?: string;
  saldoPoin: number;
  nilaiTukar: number;
  totalPerolehan: number;
  totalPenukaran: number;
  jumlahRiwayat: number;
  jumlahTransaksi: number;
  // Tanggal yyyy-MM-dd zona Asia/Jakarta, null bila belum ada riwayat.
  riwayatTerakhirPada: string | null;
};

export type LoyaltyHistoryItem = {
  idPoin: number;
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon?: string;
  jenis: string;
  jumlahPoin: number;
  poinBertanda?: number;
  nilaiPoin?: number;
  // Tanggal yyyy-MM-dd zona Asia/Jakarta, tanpa jam dari API.
  tanggal: string;
  tanggalPerolehan?: string;
  idTransaksi?: number | null;
  nomorNota?: string | null;
  statusTransaksi?: string;
  statusPembayaran?: string;
};

export type LoyaltyHistorySummary = {
  totalRiwayat?: number;
  totalPerolehan?: number;
  totalPenukaran?: number;
  selisihPoin?: number;
};

export type CustomerLoyalty = {
  idPelanggan: number;
  namaPelanggan: string;
  nama?: string;
  nomorTelepon: string;
  saldoPoin: number;
  nilaiTukar: number;
  totalPerolehan: number;
  totalPenukaran: number;
  riwayat: LoyaltyHistoryItem[];
};

export type MenuItem = {
  kode: string;
  label: string;
  path: string;
  induk: boolean;
  izin: MenuPermissions;
};

export type AppConfig = {
  product?: string;
  fiturOpsional?: Record<string, boolean | string>;
};

export type SortOrder = "saldo-desc" | "saldo-asc" | "terakhir";
