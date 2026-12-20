import { formatRupiah, formatWeightKg } from "../../../../../lib/format";

// Tanggal kalender zona Asia/Jakarta, locale en-CA menghasilkan yyyy-MM-dd.
const jakartaDayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const dateLongFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const timePartsFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  hourCycle: "h23",
});

export function todayJakarta(): string {
  return jakartaDayFormatter.format(new Date());
}

export function jakartaDayKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return jakartaDayFormatter.format(date);
}

export function formatDateLong(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return dateLongFormatter.format(date);
}

// "19 Desember 2026, 08.00" menurut zona Asia/Jakarta.
export function formatDateTimeLong(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const dayKey = jakartaDayFormatter.format(date);
  const parts = timePartsFormatter.formatToParts(date);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${formatDateLong(dayKey)}, ${hour}.${minute}`;
}

// formatRupiah bawaan memberi spasi sesudah "Rp", desain memakai
// bentuk rapat "Rp113.800".
export function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

export function formatWeightKgId(value: number): string {
  return formatWeightKg(value);
}

export function formatItemCount(value: number): string {
  return `${value.toLocaleString("id-ID")} item`;
}

export function formatLineQuantity(line: {
  jumlahKg?: number;
  jumlahItem?: number;
}): string {
  const parts: string[] = [];
  if (typeof line.jumlahKg === "number" && line.jumlahKg > 0) {
    parts.push(formatWeightKgId(line.jumlahKg));
  }
  if (typeof line.jumlahItem === "number" && line.jumlahItem > 0) {
    parts.push(formatItemCount(line.jumlahItem));
  }
  return parts.join(" / ");
}
