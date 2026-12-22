import type { TransactionStatus, PaymentStatus } from "./types";

export const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "SEMUA", label: "Semua status" },
  { value: "DITERIMA", label: "Diterima" },
  { value: "DIPROSES", label: "Diproses" },
  { value: "SIAP_DIAMBIL", label: "Siap Diambil" },
  { value: "SUDAH_DIAMBIL", label: "Sudah Diambil" },
  { value: "DIBATALKAN", label: "Dibatalkan" },
];

export const STATUS_LABEL: Record<string, string> = {
  DITERIMA: "Diterima",
  DIPROSES: "Diproses",
  SIAP_DIAMBIL: "Siap Diambil",
  SUDAH_DIAMBIL: "Sudah Diambil",
  DIBATALKAN: "Dibatalkan",
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  BELUM_LUNAS: "Belum Lunas",
  DP: "DP",
  LUNAS: "Lunas",
};

export function statusBadgeClass(status: string): string {
  switch (status as TransactionStatus) {
    case "DITERIMA": return "badge badge-blue";
    case "DIPROSES": return "badge badge-amber";
    case "SIAP_DIAMBIL": return "badge badge-green";
    case "SUDAH_DIAMBIL": return "badge badge-gray";
    case "DIBATALKAN": return "badge badge-red";
    default: return "badge badge-gray";
  }
}

export function paymentBadgeClass(status: string): string {
  switch (status as PaymentStatus) {
    case "LUNAS": return "badge badge-green";
    case "DP": return "badge badge-amber";
    case "BELUM_LUNAS": return "badge badge-red";
    default: return "badge badge-gray";
  }
}

export const PROCESS_STEPS = ["PENCUCIAN", "PENGERINGAN", "PENYETRIKAAN", "SELESAI"] as const;
export const STEP_LABEL: Record<string, string> = {
  PENCUCIAN: "Pencucian",
  PENGERINGAN: "Pengeringan",
  PENYETRIKAAN: "Penyetrikaan",
  SELESAI: "Selesai",
};
