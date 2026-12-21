import type { MenuPermissions } from "../../../../lib/types";

export type Promo = {
  idPromo: number;
  namaPromo: string;
  jenisDiskon: "PERSEN" | "NOMINAL" | string;
  nilaiDiskon: number;
  tanggalMulai: string;
  tanggalBerakhir: string;
  minimalTransaksi: number;
  statusAktif: boolean;
  aktif?: boolean;
  status?: string;
  batasPemakaian?: number | null;
  kuota?: number | null;
  sisaKuota?: number | null;
  sisa?: number | null;
  jumlahVoucher?: number;
  jumlahTerpakai?: number;
  terpakai?: number;
  voucherTersedia?: number;
  voucherTerpakai?: number;
};

export type Voucher = {
  idVoucher: number;
  idPromo: number;
  kodeVoucher: string;
  namaPromo: string;
  jenisDiskon?: string;
  nilaiDiskon?: number;
  minimalTransaksi?: number;
  tanggalMulai: string;
  tanggalBerakhir: string;
  statusPakai: boolean;
  statusAktif: boolean;
  aktif?: boolean;
  promoAktif?: boolean;
  status?: string;
  kuota?: number | null;
  batasPemakaian?: number | null;
  jumlahTerpakai?: number;
  terpakai?: number;
  sisaKuota?: number | null;
  sisa?: number | null;
  dibuatPada?: string;
};

export type PromotionsSummary = {
  totalPromo?: number;
  promoAktif?: number;
  promoNonaktif?: number;
  totalVoucher?: number;
  voucherAktif?: number;
  voucherNonaktif?: number;
  voucherTerpakai?: number;
  voucherTersedia?: number;
  sisaVoucher?: number;
  totalKuota?: number | null;
  sisaKuota?: number | null;
  totalTerpakai?: number;
};

export type PromotionsResponse = {
  data?: Promo[];
  voucher?: Voucher[];
  ringkasan?: PromotionsSummary;
  pesan?: string;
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

export type TabKey = "promo" | "voucher";

export type DisplayStatus = "AKTIF" | "NONAKTIF" | "BERAKHIR";

export type StatusFilter = "" | DisplayStatus;

export type DialogTrigger = HTMLElement | null;
