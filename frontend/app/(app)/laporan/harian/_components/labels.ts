const transactionStatusLabels: Record<string, string> = {
  DITERIMA: "Diterima",
  DIPROSES: "Diproses",
  SIAP_DIAMBIL: "Siap Diambil",
  SUDAH_DIAMBIL: "Sudah Diambil",
  DIBATALKAN: "Dibatalkan",
};

export function transactionStatusLabel(value: string): string {
  return transactionStatusLabels[value] ?? value;
}

const paymentStatusLabels: Record<string, string> = {
  LUNAS: "Lunas",
  DP: "DP",
  BELUM_LUNAS: "Belum Lunas",
};

export function paymentStatusLabel(value: string): string {
  return paymentStatusLabels[value] ?? value;
}

export function transactionBadgeClass(value: string): string {
  switch (value) {
    case "DITERIMA":
      return "badge-blue";
    case "DIPROSES":
      return "badge-amber";
    case "SIAP_DIAMBIL":
      return "badge-green";
    case "SUDAH_DIAMBIL":
      return "badge-gray";
    case "DIBATALKAN":
      return "badge-red";
    default:
      return "badge-gray";
  }
}

// Warna pill memakai kelas badge bawaan globals.css.
export function paymentBadgeClass(value: string): string {
  switch (value) {
    case "LUNAS":
      return "badge-green";
    case "DP":
      return "badge-amber";
    case "BELUM_LUNAS":
      return "badge-red";
    default:
      return "badge-gray";
  }
}
