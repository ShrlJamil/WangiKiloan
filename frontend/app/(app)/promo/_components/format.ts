import { formatDate, formatRupiah } from "../../../../lib/format";
import type { DisplayStatus, Promo, Voucher } from "./types";

const jakartaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Jakarta",
});

const monthFormatter = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  timeZone: "UTC",
});

// Tanggal hari ini zona Asia/Jakarta, bentuk yyyy-MM-dd. Tidak memakai
// toISOString karena itu mengikuti UTC dan bisa mundur sehari.
export function todayJakarta(): string {
  return jakartaDateFormatter.format(new Date());
}

// Kunci bulan berjalan zona Asia/Jakarta, bentuk yyyy-MM.
export function jakartaMonthKey(value: string | Date = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  const parts = jakartaDateFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

export function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

function dateParts(value: string): { year: number; month: number; day: number } {
  const [year, month, day] = value.split("-").map((part) => Number(part));
  return {
    year: Number.isFinite(year) ? year : 1970,
    month: Number.isFinite(month) ? month : 1,
    day: Number.isFinite(day) ? day : 1,
  };
}

function monthName(month: number): string {
  return monthFormatter.format(new Date(Date.UTC(2026, month - 1, 1)));
}

// Masa berlaku promo atau voucher. Bulan dan tahun sama dipadatkan
// menjadi "1 sampai 31 Desember 2026".
export function formatPeriod(start: string, end: string): string {
  if (!start || !end) return "-";
  const awal = dateParts(start);
  const akhir = dateParts(end);
  if (awal.year === akhir.year && awal.month === akhir.month) {
    return `${awal.day} sampai ${akhir.day} ${monthName(akhir.month)} ${akhir.year}`;
  }
  return `${formatDate(start)} sampai ${formatDate(end)}`;
}

export function promoStatus(promo: Promo, today = todayJakarta()): DisplayStatus {
  if (promo.tanggalBerakhir && today > promo.tanggalBerakhir) return "BERAKHIR";
  if (!promo.statusAktif) return "NONAKTIF";
  return "AKTIF";
}

// Null berarti kuota tidak dibatasi, bukan nol.
export function voucherSisa(voucher: Voucher): number | null {
  if (typeof voucher.sisaKuota === "number") return voucher.sisaKuota;
  if (typeof voucher.sisa === "number") return voucher.sisa;
  const kuota = voucher.kuota ?? voucher.batasPemakaian;
  if (typeof kuota !== "number") return null;
  const terpakai = voucher.jumlahTerpakai ?? voucher.terpakai ?? 0;
  return Math.max(0, kuota - terpakai);
}

export function voucherStatus(
  voucher: Voucher,
  today = todayJakarta(),
): DisplayStatus {
  const sisa = voucherSisa(voucher);
  if (
    (sisa !== null && sisa <= 0) ||
    (voucher.tanggalBerakhir && today > voucher.tanggalBerakhir)
  ) {
    return "BERAKHIR";
  }
  if (!voucher.statusAktif || voucher.promoAktif === false) return "NONAKTIF";
  return "AKTIF";
}

export function statusLabel(status: DisplayStatus): string {
  if (status === "AKTIF") return "Aktif";
  if (status === "NONAKTIF") return "Nonaktif";
  return "Berakhir";
}

export function statusBadgeClass(status: DisplayStatus): string {
  return status === "AKTIF" ? "badge badge-green" : "badge badge-gray";
}

export function promoIsActiveNow(promo: Promo, today = todayJakarta()): boolean {
  return (
    promo.statusAktif &&
    (!promo.tanggalMulai || today >= promo.tanggalMulai) &&
    (!promo.tanggalBerakhir || today <= promo.tanggalBerakhir)
  );
}

export function jenisDiskonLabel(jenis: string): string {
  return jenis === "NOMINAL" ? "Nominal" : "Persen";
}

export function nilaiDiskonLabel(promo: Promo): string {
  return promo.jenisDiskon === "NOMINAL"
    ? formatRupiahTight(promo.nilaiDiskon)
    : `${promo.nilaiDiskon} persen`;
}
