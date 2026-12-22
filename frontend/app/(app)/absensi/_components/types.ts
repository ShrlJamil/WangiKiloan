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
  peran: string;
  daftarPeran: string[];
};

export type AttendanceStatus = "HADIR" | "SUDAH_PULANG" | "BELUM_ABSEN";

export type AttendanceRow = {
  idPegawai: number;
  namaPegawai: string;
  username: string;
  jabatan: string;
  nomorTelepon: string;
  namaCabang: string;
  tanggal: string;
  status: AttendanceStatus | string;
  catatan: string;
  daftarPeran: string[];
  cabangId: number | null;
  idAbsensi: number | null;
  jamMasuk: string | null;
  jamKeluar: string | null;
};

export type AttendanceSummary = {
  totalPegawai: number;
  hadir: number;
  masihHadir: number;
  sudahPulang: number;
  belumAbsen: number;
  komisiPersen: number;
  totalKomisiBulanIni: number;
  periodeKomisi: string;
};

export type AttendanceResponse = {
  tanggal: string;
  data: AttendanceRow[];
  ringkasan: AttendanceSummary;
  cabangId?: number;
};

export type CommissionRow = {
  idPegawai: number;
  namaPegawai: string;
  periode: string;
  namaCabang: string;
  hariHadir: number;
  jumlahTransaksi: number;
  totalTransaksi: number;
  komisiPersen: number;
  totalKomisi: number;
  cabangId: number | null;
};

export type CommissionSummary = {
  totalPegawai: number;
  hariHadir: number;
  jumlahTransaksi: number;
  totalTransaksi: number;
  komisiPersen: number;
  totalKomisi: number;
};

export type CommissionResponse = {
  periode: string;
  data: CommissionRow[];
  totalKomisi: number;
  ringkasan: CommissionSummary;
  cabangId?: number;
};

export type PageStatus = "loading" | "ready" | "denied" | "inactive" | "error";
