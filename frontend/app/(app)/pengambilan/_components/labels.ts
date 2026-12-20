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
