import { formatDate, formatRupiah } from "../../../../lib/format";
import type { LoyaltyHistoryItem } from "./types";

const jakartaDateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Jakarta",
});

const jakartaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Jakarta",
});

export function formatNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString("id-ID") : "0";
}

// formatRupiah bawaan memberi spasi sesudah "Rp", desain halaman ini
// memakai bentuk rapat "Rp12.800".
export function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

// Nomor WhatsApp dikelompokkan 4-4-sisanya hanya bila seluruhnya digit
// dan diawali 0, bentuk lain ditampilkan apa adanya.
export function formatWhatsAppNumber(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "-";
  if (!/^\d+$/.test(raw) || !raw.startsWith("0")) return raw;
  return raw.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
}

// Tanggal penuh nama bulan, zona Asia/Jakarta, tanpa jam.
export function formatDateFull(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return formatDate(date);
}

// Waktu riwayat: API saat ini hanya mengirim tanggal (yyyy-MM-dd).
// Bila kelak mengirim timestamp ISO, jam ikut ditampilkan tanpa koma.
export function formatHistoryTime(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  if (!value.includes("T")) return formatDate(date);
  return jakartaDateTimeFormatter
    .format(date)
    .replace(/\s*pukul\s*/i, " ")
    .replace(/,/g, "")
    .trim();
}

// Kunci bulan berjalan zona Asia/Jakarta, bentuk yyyy-MM.
export function jakartaMonthKey(date: Date = new Date()): string {
  const parts = jakartaDateFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

export function jenisLabel(jenis: string): string {
  if (jenis === "PEROLEHAN") return "Perolehan";
  if (jenis === "PENUKARAN") return "Penukaran";
  const text = (jenis ?? "").replace(/_/g, " ").toLowerCase().trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "-";
}

export function jenisBadgeClass(jenis: string): string {
  if (jenis === "PEROLEHAN") return "badge badge-green";
  if (jenis === "PENUKARAN") return "badge badge-amber";
  return "badge badge-gray";
}

const paymentStatusLabels: Record<string, string> = {
  LUNAS: "lunas",
  DP: "dibayar sebagian",
  BELUM_LUNAS: "belum lunas",
};

// API riwayat tidak mengirim keterangan bebas. Kolom ini disusun dari
// jenis dan status yang memang tersedia, tanpa mengarang nominal.
export function historyDescription(item: LoyaltyHistoryItem): string {
  const status = item.statusPembayaran
    ? paymentStatusLabels[item.statusPembayaran] ??
      item.statusPembayaran.toLowerCase().replace(/_/g, " ")
    : "";
  if (item.jenis === "PEROLEHAN") {
    return status ? `Transaksi ${status}` : "Perolehan poin";
  }
  if (item.jenis === "PENUKARAN") {
    return item.nomorNota ? "Potongan transaksi" : "Penukaran poin";
  }
  const label = jenisLabel(item.jenis);
  return status ? `${label}, transaksi ${status}` : label;
}

// Jumlah selalu positif di tampilan, tandanya lewat kata.
export function pointsText(item: LoyaltyHistoryItem): string {
  const amount = Math.abs(item.jumlahPoin ?? 0);
  const signed =
    typeof item.poinBertanda === "number"
      ? item.poinBertanda
      : item.jenis === "PENUKARAN"
        ? -amount
        : amount;
  return `${signed < 0 ? "kurang" : "tambah"} ${formatNumber(amount)} poin`;
}
