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

export type Profile = {
  idPegawai: number;
  cabangId: number | null;
  nama: string;
  peran: string;
  daftarPeran: string[];
};

export type Branch = {
  idCabang: number;
  kodeCabang: string;
  namaCabang: string;
  alamat: string;
  nomorTelepon: string;
  statusAktif: boolean;
  cabangPusat: boolean;
  pusat: boolean;
  jumlahPegawai: number;
  jumlahPegawaiAktif: number;
  totalPegawai: number;
  desaKode: string | null;
  wilayah: string;
  kampung: string;
  rt: string;
  rw: string;
  patokan: string;
  kodePos: string;
  tautanPeta: string;
};

export type BranchListResponse = {
  data: Branch[];
  ringkasan?: {
    totalCabang: number;
    cabangAktif: number;
    cabangNonaktif: number;
    jumlahPegawai: number;
    cabangPusat?: { idCabang: number; namaCabang: string } | null;
  };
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

export type PageStatus = "loading" | "ready" | "denied" | "inactive" | "error";
