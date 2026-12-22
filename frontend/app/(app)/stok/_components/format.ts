import { formatDate, formatDateTime, formatWeightKg } from "../../../../lib/format";

export function formatJumlah(value: number): string {
  return Number.isFinite(value)
    ? value.toLocaleString("id-ID", { maximumFractionDigits: 2 })
    : "0";
}

// Satuan kilogram memakai format berat standar Indonesia, satuan lain
// ditampilkan sebagai angka dengan satuannya.
export function formatKuantitas(value: number, satuan: string): string {
  if ((satuan ?? "").toLowerCase() === "kg") return formatWeightKg(value);
  const text = formatJumlah(value);
  return satuan ? `${text} ${satuan}` : text;
}

export function formatTanggal(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return formatDate(date);
}

export function formatWaktu(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return formatDateTime(date);
}

const jakartaFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function jakartaDayKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = jakartaFormatter.formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
