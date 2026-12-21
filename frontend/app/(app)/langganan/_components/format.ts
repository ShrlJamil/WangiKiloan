import { formatRupiah } from "../../../../lib/format";

export function formatNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString("id-ID") : "0";
}

// formatRupiah bawaan memberi spasi sesudah "Rp", desain halaman ini
// memakai bentuk rapat "Rp60.000".
export function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

export function parseDecimal(value: string): number {
  return Number(value.trim().replace(",", "."));
}

export function metodeLabel(value: string): string {
  if (value === "TUNAI") return "Tunai";
  if (value === "TRANSFER") return "Transfer";
  if (value === "QRIS") return "QRIS";
  return value || "-";
}

export function statusLabel(value: string): string {
  if (value === "AKTIF") return "Aktif";
  if (value === "HABIS") return "Kuota habis";
  if (value === "KEDALUWARSA") return "Kedaluwarsa";
  return value || "-";
}
