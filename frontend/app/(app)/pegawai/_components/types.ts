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
  kodeCabang?: string;
  namaCabang: string;
  statusAktif?: boolean;
};

export type Employee = {
  idPegawai: number;
  cabangId: number | null;
  username: string;
  nama: string;
  nomorTelepon: string;
  jabatan: string;
  peran: string;
  daftarPeran: string[];
  statusAktif: boolean;
  namaCabang?: string;
};

export type RoleCode = "PEMILIK" | "ADMIN_CABANG" | "KASIR";

export type PageStatus = "loading" | "ready" | "denied" | "error";
