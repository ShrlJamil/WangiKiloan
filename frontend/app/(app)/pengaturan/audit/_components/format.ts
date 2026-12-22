import { formatDate } from "../../../../../lib/format";

// Waktu audit mengikuti contoh desain: "19 Desember 2026 19.41",
// tanggal panjang Indonesia lalu jam 24 jam dengan titik.
export function formatWaktuAudit(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const jam = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  })
    .format(date)
    .replace(":", ".");
  return `${formatDate(date)} ${jam}`;
}
