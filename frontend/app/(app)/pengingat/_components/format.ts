import { formatDate, formatRupiah } from "../../../../lib/format";

const jakartaDayFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const jakartaDateTimeParts = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// formatRupiah bawaan memberi spasi sesudah "Rp", desain halaman ini
// memakai bentuk rapat "Rp24.500".
export function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

// Nama bulan penuh tanpa jam, zona Asia/Jakarta.
export function formatReadyDate(value: string | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return formatDate(date);
}

// "19 Desember 2026 08.15": tanpa koma sesudah tahun, jam dan menit
// dipisah titik, selalu zona Asia/Jakarta.
export function formatHistoryTime(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const parts = jakartaDateTimeParts.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")} ${get("hour")}.${get("minute")}`;
}

// Kunci hari yyyy-MM-dd zona Asia/Jakarta, dibandingkan lewat Intl,
// bukan toISOString.
export function jakartaDayKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = jakartaDayFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

// 081234567890 -> 0812-3456-7890, 4-4-sisanya. Bentuk lain apa adanya.
export function formatPhoneDisplay(value: string | undefined | null): string {
  const raw = (value ?? "").trim();
  if (!raw) return "-";
  if (!/^\d+$/.test(raw) || !raw.startsWith("0")) return raw;
  const groups = [raw.slice(0, 4), raw.slice(4, 8), raw.slice(8)].filter(
    (group) => group.length > 0,
  );
  return groups.join("-");
}

// Nomor untuk wa.me: hanya digit, awalan 0 menjadi 62, awalan 62 tetap.
export function normalizeWhatsAppNumber(value: string | undefined | null): string {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits;
}

export function waitingPillTone(hariMenunggu: number): "red" | "amber" {
  return hariMenunggu >= 7 ? "red" : "amber";
}

export function paymentStatusLabel(status: string): string {
  if (status === "LUNAS") return "Lunas";
  if (status === "DP") return "DP";
  if (status === "BELUM_LUNAS") return "Belum Lunas";
  return status || "-";
}

export function paymentStatusTone(status: string): string {
  if (status === "LUNAS") return "badge-green";
  if (status === "DP") return "badge-amber";
  if (status === "BELUM_LUNAS") return "badge-red";
  return "badge-gray";
}
