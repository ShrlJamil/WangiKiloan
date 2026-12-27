import type { TransactionStatus } from "./types";

export const transactionStatusLabels: Record<TransactionStatus, string> = {
  DITERIMA: "Diterima",
  DIPROSES: "Diproses",
  SIAP_DIAMBIL: "Siap Diambil",
  SUDAH_DIAMBIL: "Sudah Diambil",
  DIBATALKAN: "Dibatalkan",
};

export function transactionStatusLabel(value: string): string {
  return transactionStatusLabels[value as TransactionStatus] ?? value;
}

export function transactionStatusBadge(value: string): string {
  if (value === "DITERIMA") return "badge badge-blue";
  if (value === "DIPROSES") return "badge badge-amber";
  if (value === "SIAP_DIAMBIL") return "badge badge-green";
  if (value === "SUDAH_DIAMBIL") return "badge badge-gray";
  if (value === "DIBATALKAN") return "badge badge-red";
  return "badge badge-gray";
}
