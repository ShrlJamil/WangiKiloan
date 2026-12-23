import type { PaymentStatus, RingkasanTransaksi, TransactionStatus } from "./types";

export type TabKey = "SEMUA" | "PROSES" | "SIAP_DIAMBIL" | "SUDAH_DIAMBIL";

export const TABS: { key: TabKey; label: string; countKey: keyof RingkasanTransaksi }[] = [
  { key: "SEMUA", label: "Semua", countKey: "total" },
  { key: "PROSES", label: "Dalam Proses", countKey: "dalamProses" },
  { key: "SIAP_DIAMBIL", label: "Siap Diambil", countKey: "siapDiambil" },
  { key: "SUDAH_DIAMBIL", label: "Selesai", countKey: "sudahDiambil" },
];

export const FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: "SEMUA", label: "Semua status" },
  { value: "PROSES", label: "Dalam Proses" },
  { value: "DITERIMA", label: "Diterima" },
  { value: "DIPROSES", label: "Diproses" },
  { value: "SIAP_DIAMBIL", label: "Siap Diambil" },
  { value: "SUDAH_DIAMBIL", label: "Sudah Diambil" },
  { value: "DIBATALKAN", label: "Dibatalkan" },
];

export const STATUS_LABEL: Record<string, string> = {
  DITERIMA: "Diterima",
  DIPROSES: "Diproses",
  SIAP_DIAMBIL: "Siap Diambil",
  SUDAH_DIAMBIL: "Sudah Diambil",
  DIBATALKAN: "Dibatalkan",
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  BELUM_LUNAS: "Belum Lunas",
  DP: "DP",
  LUNAS: "Lunas",
};

export function statusBadgeClass(status: string): string {
  switch (status as TransactionStatus) {
    case "DITERIMA": return "badge badge-blue";
    case "DIPROSES": return "badge badge-amber";
    case "SIAP_DIAMBIL": return "badge badge-green";
    case "SUDAH_DIAMBIL": return "badge badge-gray";
    case "DIBATALKAN": return "badge badge-red";
    default: return "badge badge-gray";
  }
}

export function paymentBadgeClass(status: string): string {
  switch (status as PaymentStatus) {
    case "LUNAS": return "badge badge-green";
    case "DP": return "badge badge-amber";
    case "BELUM_LUNAS": return "badge badge-red";
    default: return "badge badge-gray";
  }
}

export const PROCESS_STEPS = ["PENCUCIAN", "PENGERINGAN", "PENYETRIKAAN", "SELESAI"] as const;

export const STEP_LABEL: Record<string, string> = {
  PENCUCIAN: "Pencucian",
  PENGERINGAN: "Pengeringan",
  PENYETRIKAAN: "Penyetrikaan",
  SELESAI: "Selesai",
};

export type StepState = { tahap: string; label: string; waktuMulai?: string | null; waktuSelesai?: string | null; state: "done" | "active" | "todo" };

// Menyusun stepper dari data server: prosesPengerjaan (riwayat tahap)
// ditambah tahapProses/statusTransaksi untuk menandai posisi sekarang.
export function susunStepper(transaksi: {
  statusTransaksi?: string;
  tahapProses?: string;
  prosesPengerjaan?: { tahap: string; waktuMulai?: string | null; waktuSelesai?: string | null }[];
} | null): StepState[] {
  if (!transaksi) return PROCESS_STEPS.map((name) => ({ tahap: name, label: STEP_LABEL[name], state: "todo" as const }));
  const riwayat = transaksi.prosesPengerjaan ?? [];
  const perTahap = new Map<string, { waktuMulai?: string | null; waktuSelesai?: string | null }>();
  for (const item of riwayat) {
    const key = String(item.tahap || "").toUpperCase();
    if (key) perTahap.set(key, { waktuMulai: item.waktuMulai, waktuSelesai: item.waktuSelesai });
  }
  const tahap = transaksi.tahapProses ? String(transaksi.tahapProses).toUpperCase() : "";
  const status = String(transaksi.statusTransaksi || "");
  const selesaiSemua = status === "SIAP_DIAMBIL" || status === "SUDAH_DIAMBIL";
  const posisi = PROCESS_STEPS.indexOf(tahap as (typeof PROCESS_STEPS)[number]);
  return PROCESS_STEPS.map((name, idx) => {
    const rec = perTahap.get(name);
    let state: "done" | "active" | "todo" = "todo";
    if (selesaiSemua || rec?.waktuSelesai || (posisi >= 0 && idx < posisi)) state = "done";
    if (!selesaiSemua && posisi === idx) state = "active";
    if (!selesaiSemua && posisi < 0 && status === "DIPROSES" && idx === 0 && !rec) state = "active";
    if (selesaiSemua) state = "done";
    return {
      tahap: name,
      label: STEP_LABEL[name] || name,
      waktuMulai: rec?.waktuMulai,
      waktuSelesai: rec?.waktuSelesai,
      state,
    };
  });
}

export function cocokFilter(status: string, filter: string): boolean {
  if (filter === "SEMUA") return true;
  if (filter === "PROSES") return status === "DITERIMA" || status === "DIPROSES";
  return status === filter;
}
