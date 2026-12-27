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
  if (value === "DITERIMA") return "badge badge-blue";
  if (value === "DIPROSES") return "badge badge-amber";
  if (value === "SIAP_DIAMBIL") return "badge badge-green";
  if (value === "SUDAH_DIAMBIL") return "badge badge-gray";
  if (value === "DIBATALKAN") return "badge badge-red";
  return "badge badge-gray";
}

export function paymentStatusBadge(value: string): string {
  if (value === "LUNAS") return "badge badge-green";
  if (value === "DP") return "badge badge-amber";
  if (value === "BELUM_LUNAS") return "badge badge-red";
  return "badge badge-gray";
}
