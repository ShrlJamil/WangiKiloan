import type { PaymentStatus, TransactionStatus } from "./types";

export const transactionStatusLabels: Record<TransactionStatus, string> = {
  DITERIMA: "Diterima",
  DIPROSES: "Diproses",
  SIAP_DIAMBIL: "Siap diambil",
  SUDAH_DIAMBIL: "Sudah diambil",
  DIBATALKAN: "Dibatalkan",
};

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  BELUM_LUNAS: "Belum lunas",
  DP: "DP",
  LUNAS: "Lunas",
};

export function transactionStatusLabel(value: string): string {
  return transactionStatusLabels[value as TransactionStatus] ?? value;
}

export function paymentStatusLabel(value: string): string {
  return paymentStatusLabels[value as PaymentStatus] ?? value;
}

export function transactionStatusBadge(value: string): string {
  switch (value) {
    case "SIAP_DIAMBIL":
      return "badge badge-blue";
    case "SUDAH_DIAMBIL":
      return "badge badge-green";
    case "DIBATALKAN":
      return "badge badge-red";
    case "DIPROSES":
      return "badge badge-amber";
    default:
      return "badge badge-gray";
  }
}

export function paymentStatusBadge(value: string): string {
  switch (value) {
    case "LUNAS":
      return "badge badge-green";
    case "DP":
      return "badge badge-amber";
    default:
      return "badge badge-red";
  }
}
