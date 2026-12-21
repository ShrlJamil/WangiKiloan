const transactionStatusLabels: Record<string, string> = {
  DITERIMA: "Diterima",
  DIPROSES: "Diproses",
  SIAP_DIAMBIL: "Siap Diambil",
  SUDAH_DIAMBIL: "Sudah Diambil",
  DIBATALKAN: "Dibatalkan",
};

const paymentStatusLabels: Record<string, string> = {
  BELUM_LUNAS: "Belum Lunas",
  DP: "DP",
  LUNAS: "Lunas",
};

export function transactionStatusLabel(value: string): string {
  return transactionStatusLabels[value] ?? value;
}

export function paymentStatusLabel(value: string): string {
  return paymentStatusLabels[value] ?? value;
}

export function transactionStatusBadge(value: string): string {
  if (value === "SUDAH_DIAMBIL") return "badge-green";
  if (value === "SIAP_DIAMBIL") return "badge-blue";
  if (value === "DIBATALKAN") return "badge-red";
  if (value === "DIPROSES") return "badge-amber";
  return "badge-gray";
}

export function paymentStatusBadge(value: string): string {
  if (value === "LUNAS") return "badge-green";
  if (value === "DP") return "badge-amber";
  return "badge-red";
}
