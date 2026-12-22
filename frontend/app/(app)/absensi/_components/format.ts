import { formatRupiah } from "../../../../lib/format";

export function formatNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString("id-ID") : "0";
}

// formatRupiah bawaan memberi spasi sesudah "Rp", desain halaman ini
// memakai bentuk rapat "Rp336.000".
export function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

// Waktu absensi dari API berbentuk HH:MM:SS, desain menampilkan 07.02.
export function formatJam(value: string | null | undefined): string {
  if (!value) return "";
  const parts = value.split(":");
  if (parts.length < 2) return value;
  return `${parts[0].padStart(2, "0")}.${parts[1].padStart(2, "0")}`;
}

// Nilai untuk input type=time.
export function jamUntukInput(value: string | null | undefined): string {
  if (!value) return "";
  const parts = value.split(":");
  if (parts.length < 2) return "";
  return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}`;
}

export function statusLabel(value: string): string {
  if (value === "HADIR") return "Hadir";
  if (value === "SUDAH_PULANG") return "Pulang";
  if (value === "BELUM_ABSEN") return "Belum Absen";
  return value || "-";
}

export function statusBadge(value: string): string {
  if (value === "HADIR") return "badge badge-green";
  if (value === "SUDAH_PULANG") return "badge badge-blue";
  if (value === "BELUM_ABSEN") return "badge badge-amber";
  return "badge badge-gray";
}

export function jakartaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
