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

export type EmployeeOption = {
  idPegawai: number;
  nama: string;
  statusAktif?: boolean;
};

// Bentuk baris dari GET /api/audit-logs di docs/api.md.
export type AuditLogEntry = {
  id: number;
  pegawaiId: number | null;
  pegawai: string;
  namaPegawai?: string;
  aksi: string;
  entitas: string;
  entitasId: string;
  ringkasan: string;
  sebelum: unknown;
  sesudah: unknown;
  dibuatPada: string | null;
};

export type AuditSummary = {
  totalTersaring?: number;
  aktivitasHariIni?: number;
  perubahanChecklist?: number;
  perubahanPengaturan?: number;
  checklistHariIni?: number;
  pengaturanHariIni?: number;
  perAksi?: { aksi: string; jumlah: number }[];
  perEntitas?: { entitas: string; jumlah: number }[];
};

export type AuditLogResponse = {
  data?: AuditLogEntry[];
  total?: number;
  limit?: number;
  offset?: number;
  ringkasan?: AuditSummary;
  pesan?: string;
};

export type AccessStatus = "loading" | "ready" | "denied" | "error";
