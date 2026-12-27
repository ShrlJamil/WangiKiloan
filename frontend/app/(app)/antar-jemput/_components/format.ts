import {
  formatDate,
  formatDateTime,
  formatRupiah,
  formatShortDate,
  formatTime,
} from "../../../../lib/format";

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

export function formatScheduleDate(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return formatShortDate(date);
}

export function formatScheduleTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return formatTime(date);
}

export type AddressSummary = {
  primary: string;
  secondary: string;
};

// Tabel hanya perlu petunjuk lokasi yang cepat dibaca. Alamat utuh tetap
// tersedia di Detail Jadwal, jadi RT/RW, kota/kabupaten, dan kode pos
// tidak ikut memenuhi kolom.
export function summarizeAddress(value: string | null | undefined): AddressSummary {
  const full = (value ?? "").trim();
  if (!full) return { primary: "-", secondary: "" };

  const parts = full
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !/^RT\s*\d+\s*\/\s*RW\s*\d+$/i.test(part))
    .filter((part) => !/^\d{5}$/.test(part))
    .filter((part) => !/^(Kota|Kabupaten|Provinsi)\b/i.test(part));

  if (parts.length === 0) return { primary: full, secondary: "" };
  if (parts.length === 1) {
    const primary = parts[0];
    return {
      primary:
        primary.length > 72
          ? `${primary.slice(0, 71).trimEnd()}…`
          : primary,
      secondary: "",
    };
  }

  const [primary, ...rest] = parts;
  const secondary =
    rest.length >= 2 ? rest.slice(-2).join(", ") : rest[0] ?? "";
  return { primary, secondary };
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

export function statusTransaksiBadge(value: string): string {
  if (value === "DITERIMA") return "badge badge-blue";
  if (value === "DIPROSES") return "badge badge-amber";
  if (value === "SIAP_DIAMBIL") return "badge badge-green";
  if (value === "SUDAH_DIAMBIL") return "badge badge-gray";
  if (value === "DIBATALKAN") return "badge badge-red";
  return "badge badge-gray";
}

export function statusPembayaranBadge(value: string): string {
  if (value === "LUNAS") return "badge badge-green";
  if (value === "DP") return "badge badge-amber";
  if (value === "BELUM_LUNAS") return "badge badge-red";
  return "badge badge-gray";
}

export function statusPembayaranLabel(value: string): string {
  if (value === "LUNAS") return "Lunas";
  if (value === "DP") return "DP";
  if (value === "BELUM_LUNAS") return "Belum Lunas";
  return value || "-";
}
