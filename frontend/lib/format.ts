const rupiahFmt = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

export function rupiah(nilai: number): string {
  return rupiahFmt.format(nilai);
}

export function tanggalIndonesia(nilai: string | Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(nilai));
}

export function tanggalJamIndonesia(nilai: string | Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  })
    .format(new Date(nilai))
    .replace(":", ".");
}

export function beratKg(nilai: number): string {
  return `${nilai.toLocaleString("id-ID", { maximumFractionDigits: 1 })} kg`;
}
