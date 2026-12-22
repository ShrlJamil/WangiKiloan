import { formatDate, formatDateTime, formatRupiah } from "../../../../lib/format";

export function formatNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString("id-ID") : "0";
}

export function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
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
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function jakartaParts(value: string | Date): Record<string, string> {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return {};
  const parts = jakartaFormatter.formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

export function jakartaDayKey(value: string | Date): string {
  const parts = jakartaParts(value);
  return parts.year ? `${parts.year}-${parts.month}-${parts.day}` : "";
}

export function jakartaTime(value: string | Date): string {
  const parts = jakartaParts(value);
  return parts.hour ? `${parts.hour}:${parts.minute}` : "";
}

export function jakartaToday(): string {
  return jakartaDayKey(new Date());
}

export function jenisLabel(value: string): string {
  if (value === "PENJEMPUTAN") return "Penjemputan";
  if (value === "PENGANTARAN") return "Pengantaran";
  return value || "-";
}

export function jenisBadge(value: string): string {
  return value === "PENGANTARAN" ? "badge badge-green" : "badge badge-blue";
}

export function statusJadwalLabel(value: string): string {
  if (value === "TERJADWAL") return "Terjadwal";
  if (value === "DALAM_PERJALANAN") return "Dalam Perjalanan";
  if (value === "SELESAI") return "Selesai";
  if (value === "DIBATALKAN") return "Dibatalkan";
  return value || "-";
}

export function statusJadwalBadge(value: string): string {
  if (value === "TERJADWAL") return "badge badge-blue";
  if (value === "DALAM_PERJALANAN") return "badge badge-amber";
  if (value === "SELESAI") return "badge badge-green";
  if (value === "DIBATALKAN") return "badge badge-red";
  return "badge badge-gray";
}

export function statusTransaksiLabel(value: string): string {
  if (value === "DITERIMA") return "Diterima";
  if (value === "DIPROSES") return "Diproses";
  if (value === "SIAP_DIAMBIL") return "Siap Diambil";
  if (value === "SUDAH_DIAMBIL") return "Sudah Diambil";
  if (value === "DIBATALKAN") return "Dibatalkan";
  return value || "-";
}

export function statusPembayaranLabel(value: string): string {
  if (value === "LUNAS") return "Lunas";
  if (value === "DP") return "DP";
  if (value === "BELUM_LUNAS") return "Belum Lunas";
  return value || "-";
}
