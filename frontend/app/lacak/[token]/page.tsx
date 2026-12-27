import type { Metadata } from "next";
import { formatDate, formatRupiah, formatTime } from "../../../lib/format";
import { apiBaseUrl } from "../../../lib/server";
import styles from "./tracking.module.css";

export const metadata: Metadata = {
  title: "Pelacakan Cucian | WangiKiloan",
  description: "Lihat status cucian Anda di WangiKiloan.",
  robots: { index: false, follow: false },
};

type Tracking = {
  namaGerai?: string;
  logoGerai?: string;
  namaCabang?: string;
  nomorNota: string;
  statusTransaksi: string;
  tahapProses?: string;
  estimasiSelesai: string;
  statusPembayaran?: string;
  sisaTagihan?: number;
};

const STEPS = [
  { key: "PENCUCIAN", label: "Pencucian" },
  { key: "PENGERINGAN", label: "Pengeringan" },
  { key: "PENYETRIKAAN", label: "Penyetrikaan" },
  { key: "SELESAI", label: "Selesai" },
] as const;

const STATUS_COPY: Record<string, { badge: string; badgeClass: string }> = {
  DITERIMA: {
    badge: "Diterima",
    badgeClass: "badge badge-blue",
  },
  DIPROSES: {
    badge: "Diproses",
    badgeClass: "badge badge-amber",
  },
  SIAP_DIAMBIL: {
    badge: "Siap Diambil",
    badgeClass: "badge badge-green",
  },
  SUDAH_DIAMBIL: {
    badge: "Sudah Diambil",
    badgeClass: "badge badge-gray",
  },
  DIBATALKAN: {
    badge: "Dibatalkan",
    badgeClass: "badge badge-red",
  },
};

const PAYMENT_LABEL: Record<string, string> = {
  BELUM_LUNAS: "Belum Lunas",
  DP: "DP",
  LUNAS: "Lunas",
};

async function getTracking(token: string): Promise<{ data: Tracking | null; notFound: boolean }> {
  try {
    const response = await fetch(
      `${apiBaseUrl()}/api/tracking/${encodeURIComponent(token)}`,
      { cache: "no-store" },
    );
    if (response.status === 404) return { data: null, notFound: true };
    if (!response.ok) return { data: null, notFound: false };
    return { data: (await response.json()) as Tracking, notFound: false };
  } catch {
    return { data: null, notFound: false };
  }
}

function stepState(tracking: Tracking, index: number): "done" | "active" | "todo" {
  const status = tracking.statusTransaksi;
  if (status === "SIAP_DIAMBIL" || status === "SUDAH_DIAMBIL") return "done";
  if (status === "DIBATALKAN") return "todo";

  const current = STEPS.findIndex((step) => step.key === tracking.tahapProses);
  if (tracking.tahapProses === "SELESAI") return "done";
  if (current >= 0) {
    if (index < current) return "done";
    if (index === current) return "active";
    return "todo";
  }
  return index === 0 ? "active" : "todo";
}

async function getBranding(): Promise<{ storeName: string; storeLogo: string }> {
  try {
    const response = await fetch(`${apiBaseUrl()}/api/config`, {
      cache: "no-store",
    });
    if (!response.ok) return { storeName: "WangiKiloan", storeLogo: "" };
    const data = (await response.json()) as {
      namaGerai?: string;
      logoGerai?: string;
    };
    return {
      storeName: data.namaGerai?.trim() || "WangiKiloan",
      storeLogo: data.logoGerai ?? "",
    };
  } catch {
    return { storeName: "WangiKiloan", storeLogo: "" };
  }
}

function BrandPanel({
  storeName,
  storeLogo,
  branchName,
}: {
  storeName: string;
  storeLogo?: string;
  branchName?: string;
}) {
  return (
    <section className={styles.brandPanel}>
      <div className="brand brand-light">
        <span className="brand-mark">
          <img src={storeLogo || "/logo.svg"} alt="" />
        </span>
        {storeName}
      </div>
      <div className={styles.brandText}>
        <p>Laundry bersih, rapi, dan tepat waktu.</p>
        <span>
          {branchName && branchName !== storeName
            ? branchName
            : "Pantau status cucian Anda tanpa perlu login."}
        </span>
      </div>
    </section>
  );
}

export default async function TrackingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [{ data, notFound }, branding] = await Promise.all([
    getTracking(token),
    getBranding(),
  ]);

  if (!data) {
    return (
      <main className={styles.page}>
        <BrandPanel storeName={branding.storeName} storeLogo={branding.storeLogo} />
        <section className={styles.side}>
          <div className={styles.card}>
            <h1>{notFound ? "Tautan tidak ditemukan" : "Pelacakan belum bisa dibuka"}</h1>
            <p className={styles.message}>
              {notFound
                ? "Periksa kembali tautan dari gerai."
                : "Coba buka lagi sebentar lagi."}
            </p>
          </div>
        </section>
      </main>
    );
  }

  const copy = STATUS_COPY[data.statusTransaksi] ?? {
    badge: data.statusTransaksi,
    badgeClass: "badge badge-gray",
  };
  const storeName = data.namaGerai?.trim() || branding.storeName;
  const remaining = data.sisaTagihan ?? 0;

  return (
    <main className={styles.page}>
      <BrandPanel
        storeName={storeName}
        storeLogo={data.logoGerai || branding.storeLogo}
        branchName={data.namaCabang}
      />
      <section className={styles.side}>
        <article className={styles.card}>
          <div className={styles.cardHead}>
            <h1>Status Cucian Anda</h1>
            <span className={copy.badgeClass}>{copy.badge}</span>
          </div>

          <ol className={styles.steps} aria-label="Tahap pengerjaan cucian">
            {STEPS.map((step, index) => {
              const state = stepState(data, index);
              return (
                <li key={step.key} className={styles[state]}>
                  <span className={styles.stepDot} aria-hidden="true">
                    {state === "done" ? "✓" : index + 1}
                  </span>
                  <span>{step.label}</span>
                </li>
              );
            })}
          </ol>

          <dl className={styles.details}>
            <div>
              <dt>Nomor Nota</dt>
              <dd className={styles.receiptNumber}>{data.nomorNota}</dd>
            </div>
            <div>
              <dt>Estimasi Selesai</dt>
              <dd>
                {formatDate(data.estimasiSelesai)}
                <span className={styles.detailSub}>Pukul {formatTime(data.estimasiSelesai)} WIB</span>
              </dd>
            </div>
            <div>
              <dt>Status Pembayaran</dt>
              <dd>
                <span
                  className={
                    data.statusPembayaran === "LUNAS"
                      ? "badge badge-green"
                      : data.statusPembayaran === "DP"
                        ? "badge badge-amber"
                        : data.statusPembayaran === "BELUM_LUNAS"
                          ? "badge badge-red"
                          : "badge badge-gray"
                  }
                >
                  {PAYMENT_LABEL[data.statusPembayaran ?? ""] ?? data.statusPembayaran ?? "-"}
                </span>
              </dd>
            </div>
            <div>
              <dt>Sisa Tagihan</dt>
              <dd className={remaining > 0 ? styles.remaining : styles.paid}>
                {remaining > 0 ? formatRupiah(remaining) : "Lunas"}
              </dd>
            </div>
          </dl>

        </article>
      </section>
    </main>
  );
}
