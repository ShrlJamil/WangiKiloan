export type IzinMenu = {
  bisaBuat: boolean;
  bisaBaca: boolean;
  bisaUbah: boolean;
  bisaHapus: boolean;
};

export type ItemMenu = {
  kode: string;
  label: string;
  labelPendek?: string;
  ikon: string;
  path: string;
  urutan: number;
  kodeFitur: string | null;
  indukKode: string | null;
  // true untuk menu pengelompok dropdown, bukan halaman, path kosong.
  induk: boolean;
  izin: IzinMenu;
};

export type Pegawai = {
  idPegawai: number;
  cabangId: number | null;
  username: string;
  nama: string;
  nomorTelepon: string;
  jabatan: string;
  peran: string;
  daftarPeran: string[];
  statusAktif: boolean;
};

export type Cabang = {
  idCabang: number;
  kodeCabang: string;
  namaCabang: string;
  statusAktif?: boolean;
};

export const labelPeran: Record<string, string> = {
  PEMILIK: "Pemilik",
  ADMIN_CABANG: "Admin Cabang",
  KASIR: "Kasir",
};
