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

export type InventoryItem = {
  idBahan: number;
  namaBahan: string;
  satuan: string;
  jumlahStok: number;
  stok: number;
  batasMinimum: number;
  perluIsiUlang: boolean;
  statusStok: string;
  namaCabang: string;
  diperbaruiPada: string;
  jumlahMutasi: number;
  totalMasuk: number;
  totalKeluar: number;
  mutasiTerakhirPada: string | null;
  cabangId: number | null;
};

export type InventoryResponse = {
  data: InventoryItem[];
  ringkasan?: {
    totalBahan: number;
    perluIsiUlang: number;
    stokHabis: number;
    stokAman: number;
    totalStokPerSatuan: Record<string, number>;
  };
};

export type StockMovement = {
  idMutasi: number;
  idBahan: number;
  namaBahan: string;
  satuan: string;
  namaCabang: string;
  jenis: string;
  jumlah: number;
  keterangan: string;
  namaPegawai: string;
  dicatatOleh: string;
  dibuatPada: string;
  jumlahStok: number;
  batasMinimum: number;
  perluIsiUlang: boolean;
  cabangId: number | null;
  pegawaiId: number | null;
  idPegawai: number | null;
};

export type MovementResponse = {
  data: StockMovement[];
  ringkasan?: {
    totalMutasi: number;
    totalMasuk: number;
    totalKeluar: number;
    selisih: number;
  };
};

export type MutationKind = "MASUK" | "KELUAR";

export type PageStatus = "loading" | "ready" | "denied" | "inactive" | "error";
