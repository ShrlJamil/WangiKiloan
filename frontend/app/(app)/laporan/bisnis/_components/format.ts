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

export function todayJakarta(): string {
  return jakartaDayFormatter.format(new Date());
}

export function addDaysJakarta(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  date.setUTCDate(date.getUTCDate() + days);
  return jakartaDayFormatter.format(date);
}

// Rentang bawaan backend: 30 hari terakhir termasuk hari ini.
export function defaultRange(): { dari: string; sampai: string } {
  const sampai = todayJakarta();
  return { dari: addDaysJakarta(sampai, -29), sampai };
}

export function formatDateLong(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return dateLongFormatter.format(date);
}

export function dayOfMonth(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return String(date.getDate());
}

// formatRupiah bawaan memberi spasi sesudah "Rp", desain memakai
// bentuk rapat "Rp5.878.000".
export function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

export function formatWeightKgId(value: number): string {
  return formatWeightKg(value);
}

export function formatItemCount(value: number): string {
  return `${value.toLocaleString("id-ID")} item`;
}
