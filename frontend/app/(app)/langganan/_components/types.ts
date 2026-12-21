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

export type Employee = {
  peran: string;
  daftarPeran: string[];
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

export type SubscriptionSummary = {
  paketAktif: number;
  totalPaket: number;
  pelangganBerlangganan: number;
  totalPelanggan: number;
  sisaSaldoSemua: number;
  sisaKuotaKgSemua: number;
};

export type SubscriptionRow = {
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon: string;
  alamat: string;
  namaPaket: string;
  jumlahSaldo: number;
  jumlahPaketAktif: number;
  sisaSaldo: number;
  sisaKuotaKg: number;
  totalSisaSaldo: number;
  totalSisaKuotaKg: number;
  status: string;
  tanggalBerakhirTerdekat: string | null;
  tanggalBerakhirTerakhir: string | null;
};

export type TopUpResult = {
  idSaldo: number;
  idMutasi: number;
  idPelanggan: number;
  paket: SubscriptionPackage;
  sisaSaldo: number;
  sisaKuotaKg: number;
  tanggalMulai: string;
  tanggalBerakhir: string;
  metodePembayaran: string;
  jumlahBayar: number;
  namaPengirim: string;
  bankPengirim: string;
};

export type PageStatus = "loading" | "ready" | "denied" | "inactive" | "error";
