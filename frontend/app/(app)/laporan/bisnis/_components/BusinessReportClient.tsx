"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Dropdown from "../../../../../components/Dropdown";
import DatePicker from "../../../../../components/DatePicker";
import { EmptyCard, PageHeader } from "../../../../../components/EmptyPage";
import BarChart from "./BarChart";
import ExportMenu, { type ExportFormat } from "./ExportMenu";
import {
  defaultRange,
  formatItemCount,
  formatRupiahTight,
  formatWeightKgId,
} from "./format";
import type {
  AccessStatus,
  AnalyticsResponse,
  AnalyticsService,
  AppliedFilters,
  AppConfig,
  BranchOption,
  MenuItem,
} from "./types";
import styles from "../laporan-bisnis.module.css";
import Pagination, { usePagination } from "../../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../../lib/session-cache";
import Icon from "../../../../../components/Icon";

const MENU_CODE = "laporan-lanjutan";
const FEATURE_KEY = "laporanBisnisLanjutan";
const FEATURE_HAK_AKSES = "hakAksesPemilikDanPegawai";
const ACCESS_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const REPORT_ERROR_FALLBACK = "Laporan belum bisa dimuat. Coba lagi.";
const INACTIVE_MESSAGE =
  "Fitur Laporan Bisnis Lanjutan tidak aktif di paket saat ini.";

type Toast = { tone: "success" | "error"; message: string };

function KpiSkeleton() {
  return (
    <div className={styles.kpiGrid} aria-hidden="true">
      {[0, 1, 2, 3].map((item) => (
        <div key={item} className={`${styles.panel} ${styles.kpiCard}`}>
          <span className={styles.skeletonShort} />
          <span className={styles.skeletonLong} />
        </div>
      ))}
    </div>
  );
}

function ReportSkeleton() {
  return (
    <>
      <KpiSkeleton />
      <section className={styles.panel} aria-hidden="true">
        <span className={styles.skeletonTitle} />
        <span className={styles.skeletonChart} />
      </section>
      <div className={styles.splitGrid}>
        {[0, 1].map((item) => (
          <section key={item} className={styles.panel} aria-hidden="true">
            <span className={styles.skeletonTitle} />
            <span className={styles.skeletonRows} />
          </section>
        ))}
      </div>
    </>
  );
}

function layananJumlah(layanan: AnalyticsService): string {
  const parts: string[] = [];
  if (layanan.totalKg > 0) parts.push(formatWeightKgId(layanan.totalKg));
  if (layanan.totalItem > 0) parts.push(formatItemCount(layanan.totalItem));
  return parts.length > 0 ? parts.join(" / ") : "-";
}

function ReportContent({ report }: { report: AnalyticsResponse }) {
  const servicePage = usePagination(report.layananTerlaris, 10, `${report.dari}|${report.sampai}`);
  const promoUsePage = usePagination(report.promoTerpakai, 10, `${report.dari}|${report.sampai}`);
  const daily = report.deretHarian ?? report.pendapatanPerHari ?? [];
  const metode = [...(report.perMetodePembayaran ?? report.metodePembayaran ?? [])].sort(
    (a, b) => b.jumlahTransaksi - a.jumlahTransaksi,
  );
  const maxCabang = report.perCabang.reduce(
    (max, cabang) => Math.max(max, cabang.pendapatan),
    0,
  );
  const voucherTerpakai =
    report.voucherTerpakai ?? report.jumlahVoucherTerpakai;
  const tanpaData =
    report.jumlahTransaksi === 0 &&
    report.pendapatan === 0 &&
    report.pelangganBaru === 0;

  const kartu: { label: string; value: string; sub?: string; icon: string }[] = [
    { label: "Pendapatan", icon: "wallet", value: formatRupiahTight(report.pendapatan) },
    {
      label: "Transaksi", icon: "receipt",
      value: report.jumlahTransaksi.toLocaleString("id-ID"),
      sub: `${formatWeightKgId(report.totalKg)} total`,
    },
    {
      label: "Rata-rata Transaksi", icon: "chart",
      value: formatRupiahTight(report.rataRataNilaiTransaksi),
    },
    {
      label: "Pelanggan Baru", icon: "users",
      value: report.pelangganBaru.toLocaleString("id-ID"),
    },
  ];

  return (
    <>
      {tanpaData ? (
        <p className={styles.emptyBanner}>
          Belum ada data pada rentang dan cabang ini.
        </p>
      ) : null}

      <div className={styles.kpiGrid}>
        {kartu.map((item) => (
          <div key={item.label} className={`${styles.panel} ${styles.kpiCard}`}>
            <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name={item.icon} size={17} /></span><span className={styles.kpiLabel}>{item.label}</span></span>
            <span className={styles.kpiValue}>{item.value}</span>
            {item.sub ? <span className={styles.kpiSub}>{item.sub}</span> : null}
          </div>
        ))}
      </div>

      <section className={`${styles.panel} ${styles.chartCard}`}>
        <h2 className={styles.sectionTitle}>Pendapatan per Hari</h2>
        {daily.length === 0 ? (
          <p className={styles.sectionEmpty}>
            Belum ada data harian pada rentang ini.
          </p>
        ) : (
          <BarChart points={daily} />
        )}
      </section>

      <div className={styles.splitGrid}>
        <section className={styles.panel}>
          <h2 className={styles.sectionTitle}>Pendapatan per Cabang</h2>
          {report.perCabang.length === 0 ? (
            <p className={styles.sectionEmpty}>
              Belum ada pendapatan cabang pada rentang ini.
            </p>
          ) : (
            <div className={styles.branchList}>
              {report.perCabang.map((cabang) => (
                <div key={cabang.namaCabang} className={styles.branchRow}>
                  <div className={styles.branchHead}>
                    <strong>{cabang.namaCabang}</strong>
                    <span className={styles.branchCount}>
                      {cabang.jumlahTransaksi.toLocaleString("id-ID")} transaksi
                    </span>
                    <span className={styles.branchAmount}>
                      {formatRupiahTight(cabang.pendapatan)}
                    </span>
                  </div>
                  <div className={styles.progressTrack}>
                    <span
                      className={styles.progressFill}
                      style={{
                        width: `${
                          maxCabang > 0
                            ? Math.max(
                                2,
                                (cabang.pendapatan / maxCabang) * 100,
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={styles.panel}>
          <h2 className={styles.sectionTitle}>Metode Pembayaran</h2>
          <div className={styles.methodList}>
            {metode.map((item) => (
              <div key={item.metode} className={styles.methodRow}>
                <span className={styles.methodLabel}>
                  {item.label || item.metode}
                </span>
                <span className={styles.methodCount}>
                  {item.jumlahTransaksi.toLocaleString("id-ID")} transaksi
                </span>
                <span className={styles.methodAmount}>
                  {formatRupiahTight(item.pendapatan)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className={styles.splitGrid}>
        <section className={styles.panel}>
          <h2 className={styles.sectionTitle}>Layanan Terlaris</h2>
          {report.layananTerlaris.length === 0 ? (
            <p className={styles.sectionEmpty}>
              Belum ada layanan pada rentang ini.
            </p>
          ) : (
            <>
            <div className={styles.tableWrap}>
              <table className={styles.table} aria-label="Layanan terlaris">
                <thead>
                  <tr>
                    <th>Layanan</th>
                    <th>Transaksi</th>
                    <th>Berat atau Item</th>
                    <th className={styles.rightCell}>Pendapatan</th>
                  </tr>
                </thead>
                <tbody>
                  {servicePage.pageItems.map((layanan) => (
                    <tr key={layanan.namaLayanan}>
                      <td data-label="Layanan" className={styles.strongCell}>
                        {layanan.namaLayanan}
                      </td>
                      <td data-label="Transaksi" className={styles.cell}>
                        {layanan.jumlahBaris.toLocaleString("id-ID")}
                      </td>
                      <td data-label="Berat atau Item" className={styles.cell}>
                        {layananJumlah(layanan)}
                      </td>
                      <td
                        data-label="Pendapatan"
                        className={`${styles.cell} ${styles.rightCell}`}
                      >
                        {formatRupiahTight(layanan.pendapatan)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
              <Pagination page={servicePage.page} totalPages={servicePage.totalPages} total={servicePage.total} start={servicePage.start} end={servicePage.end} onPageChange={servicePage.setPage} />
            </>
          )}
        </section>

        <section className={styles.panel}>
          <h2 className={styles.sectionTitle}>Promo dan Voucher Terpakai</h2>
          {report.promoTerpakai.length === 0 ? (
            <p className={styles.sectionEmpty}>
              Belum ada promo atau voucher terpakai.
            </p>
          ) : (
            <>
            <div className={styles.tableWrap}>
              <table
                className={styles.table}
                aria-label="Promo dan voucher terpakai"
              >
                <thead>
                  <tr>
                    <th>Kode atau Promo</th>
                    <th className={styles.rightCell}>Terpakai</th>
                    <th className={styles.rightCell}>Total Potongan</th>
                  </tr>
                </thead>
                <tbody>
                  {promoUsePage.pageItems.map((promo) => (
                    <tr key={promo.namaPromo}>
                      <td data-label="Kode atau Promo" className={styles.strongCell}>
                        {promo.namaPromo}
                      </td>
                      <td
                        data-label="Terpakai"
                        className={`${styles.cell} ${styles.rightCell}`}
                      >
                        {promo.jumlahTerpakai.toLocaleString("id-ID")}
                      </td>
                      <td
                        data-label="Total Potongan"
                        className={`${styles.cell} ${styles.rightCell}`}
                      >
                        {formatRupiahTight(promo.totalPotongan)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
              <Pagination page={promoUsePage.page} totalPages={promoUsePage.totalPages} total={promoUsePage.total} start={promoUsePage.start} end={promoUsePage.end} onPageChange={promoUsePage.setPage} />
            </>
          )}
          <div className={styles.promoSummary}>
            <span>{voucherTerpakai.toLocaleString("id-ID")} voucher</span>
            <span>{report.poinTerpakai.toLocaleString("id-ID")} poin</span>
            <span>Total potongan {formatRupiahTight(report.totalPotongan)}</span>
          </div>
        </section>
      </div>

      <section className={styles.panel}>
        <h2 className={styles.sectionTitle}>Langganan Pelanggan</h2>
        <div className={styles.subscriptionGrid}>
          <div className={styles.subscriptionItem}>
            <span>Pelanggan Berlangganan</span>
            <strong>
              {report.langganan.pelangganBerlangganan.toLocaleString("id-ID")}
            </strong>
          </div>
          <div className={styles.subscriptionItem}>
            <span>Saldo Beredar</span>
            <strong>{formatRupiahTight(report.langganan.saldoBeredar)}</strong>
          </div>
          <div className={styles.subscriptionItem}>
            <span>Pemakaian Saldo</span>
            <strong>{formatRupiahTight(report.langganan.pemakaianSaldo)}</strong>
          </div>
        </div>
      </section>
    </>
  );
}

export default function BusinessReportClient() {
  const router = useRouter();

  const [accessStatus, setAccessStatus] = useState<AccessStatus>("loading");
  const [accessError, setAccessError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [draft, setDraft] = useState<AppliedFilters>(() => ({
    ...defaultRange(),
    cabangId: "",
  }));
  const [applied, setApplied] = useState<AppliedFilters>(draft);
  const [filterError, setFilterError] = useState("");

  const [report, setReport] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const redirectingRef = useRef(false);
  const reportSeqRef = useRef(0);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadAccess() {
      setAccessStatus("loading");
      setAccessError("");
      try {
        const [menuResponse, configResponse, profileResponse] = await Promise.all([
          cachedSessionFetch("/api/proxy/menu", { cache: "no-store", signal: controller.signal }),
          cachedSessionFetch("/api/proxy/config", { cache: "no-store", signal: controller.signal }),
          cachedSessionFetch("/api/proxy/auth/me", { cache: "no-store", signal: controller.signal }),
        ]);
        if (
          menuResponse.status === 401 ||
          configResponse.status === 401 ||
          profileResponse.status === 401
        ) {
          redirectToLogin();
          return;
        }
        const menuPayload = (await menuResponse.json().catch(() => ({}))) as {
          data?: MenuItem[];
          pesan?: string;
        };
        const configPayload = configResponse.ok
          ? ((await configResponse.json().catch(() => null)) as AppConfig | null)
          : null;
        const profilePayload = profileResponse.ok
          ? ((await profileResponse.json().catch(() => null)) as {
              daftarPeran?: string[];
            } | null)
          : null;
        if (controller.signal.aborted) return;
        if (!menuResponse.ok) {
          setAccessStatus("error");
          setAccessError(menuPayload.pesan || ACCESS_ERROR_FALLBACK);
          return;
        }
        const menuList = Array.isArray(menuPayload.data) ? menuPayload.data : [];
        const item = menuList.find((entry) => entry.kode === MENU_CODE);
        if (!item || !item.izin?.bisaBaca) {
          const aktif = configPayload?.fiturOpsional?.[FEATURE_KEY];
          setAccessStatus(aktif === false ? "inactive" : "denied");
          return;
        }
        // Backend menegakkan pengelola (pemilik/admin cabang) hanya saat
        // fitur Hak Akses aktif; di P1 dan P2 semua pegawai berwenang.
        const hakAkses = configPayload?.fiturOpsional?.[FEATURE_HAK_AKSES] === true;
        const peran = Array.isArray(profilePayload?.daftarPeran)
          ? profilePayload?.daftarPeran ?? []
          : [];
        if (
          hakAkses &&
          !peran.includes("PEMILIK") &&
          !peran.includes("ADMIN_CABANG")
        ) {
          setAccessStatus("denied");
          return;
        }
        setAccessStatus("ready");
      } catch {
        if (controller.signal.aborted) return;
        setAccessStatus("error");
        setAccessError("Server belum bisa dihubungi. Coba lagi.");
      }
    }

    void loadAccess();
    return () => controller.abort();
  }, [redirectToLogin, reloadKey]);

  const loadBranches = useCallback(async () => {
    try {
      const response = await cachedSessionFetch("/api/proxy/branches", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      if (!response.ok) return;
      const payload = (await response.json().catch(() => ({}))) as {
        data?: BranchOption[];
      };
      setBranches(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      // Dropdown tetap berisi "Semua Cabang" bila daftar cabang gagal dimuat.
    }
  }, [redirectToLogin]);

  useEffect(() => {
    if (accessStatus !== "ready") return;
    void loadBranches();
  }, [accessStatus, loadBranches]);

  const loadReport = useCallback(
    async (filters: AppliedFilters) => {
      const seq = ++reportSeqRef.current;
      setLoading(true);
      setReportError("");
      const params = new URLSearchParams({
        dari: filters.dari,
        sampai: filters.sampai,
      });
      if (filters.cabangId) params.set("cabangId", filters.cabangId);
      try {
        const response = await fetch(
          `/api/proxy/reports/analytics?${params.toString()}`,
          { cache: "no-store" },
        );
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as AnalyticsResponse;
        if (reportSeqRef.current !== seq) return;
        if (!response.ok) {
          setReportError(payload.pesan || REPORT_ERROR_FALLBACK);
          return;
        }
        setReport(payload);
      } catch {
        if (reportSeqRef.current !== seq) return;
        setReportError("Server belum bisa dihubungi. Coba lagi.");
      } finally {
        if (reportSeqRef.current === seq) setLoading(false);
      }
    },
    [redirectToLogin],
  );

  useEffect(() => {
    if (accessStatus !== "ready") return;
    void loadReport(applied);
  }, [accessStatus, applied, loadReport]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const branchOptions = useMemo(
    () => [
      { value: "", label: "Semua Cabang" },
      ...branches.filter((branch) => branch.statusAktif !== false).map((branch) => ({
        value: String(branch.idCabang),
        label: branch.namaCabang,
      })),
    ],
    [branches],
  );

  function applyFilters() {
    if (!draft.dari || !draft.sampai) {
      setFilterError("Isi tanggal mulai dan tanggal berakhir.");
      return;
    }
    if (draft.dari > draft.sampai) {
      setFilterError("Tanggal mulai tidak boleh setelah tanggal berakhir.");
      return;
    }
    setFilterError("");
    setApplied({ ...draft });
  }

  async function exportReport(format: ExportFormat) {
    if (exporting) return;
    setExporting(format);
    try {
      const params = new URLSearchParams({
        dari: applied.dari,
        sampai: applied.sampai,
        format,
      });
      if (applied.cabangId) params.set("cabangId", applied.cabangId);
      const response = await fetch(
        `/api/proxy/reports/analytics/export?${params.toString()}`,
        { cache: "no-store" },
      );
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          pesan?: string;
        };
        setToast({
          tone: "error",
          message: payload.pesan || "Laporan gagal diekspor. Coba lagi.",
        });
        return;
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const filename =
        match?.[1] ||
        `laporan-bisnis-${applied.dari}_${applied.sampai}.${format}`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setToast({ tone: "success", message: "Laporan berhasil diekspor" });
    } catch {
      setToast({
        tone: "error",
        message: "Laporan gagal diekspor. Coba lagi.",
      });
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Laporan Bisnis"
        action={
          accessStatus === "ready" ? (
            <ExportMenu onExport={exportReport} exporting={exporting} />
          ) : undefined
        }
      />

      {accessStatus === "loading" ? (
        <ReportSkeleton />
      ) : accessStatus === "inactive" ? (
        <EmptyCard>
          <p>{INACTIVE_MESSAGE}</p>
        </EmptyCard>
      ) : accessStatus === "denied" ? (
        <EmptyCard>
          <p>Anda tidak memiliki akses ke halaman ini.</p>
        </EmptyCard>
      ) : accessStatus === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>
              {accessError || ACCESS_ERROR_FALLBACK}
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Coba lagi
            </button>
          </div>
        </EmptyCard>
      ) : (
        <>
          <div className={styles.filterBar} aria-label="Filter laporan">
            <label className={styles.filterField}>
              <span className={styles.fieldLabel}>Tanggal Mulai</span>
              <DatePicker
                className={styles.input}
                value={draft.dari}
                max={draft.sampai || undefined}
                onChange={(value) =>
                  setDraft((previous) => ({ ...previous, dari: value }))
                }
                clearable
                ariaLabel="Tanggal mulai"
              />
            </label>
            <label className={styles.filterField}>
              <span className={styles.fieldLabel}>Tanggal Berakhir</span>
              <DatePicker
                className={styles.input}
                value={draft.sampai}
                min={draft.dari || undefined}
                onChange={(value) =>
                  setDraft((previous) => ({ ...previous, sampai: value }))
                }
                clearable
                ariaLabel="Tanggal berakhir"
              />
            </label>
            <Dropdown
              label="Cabang"
              value={draft.cabangId}
              options={branchOptions}
              onSelect={(value) =>
                setDraft((previous) => ({ ...previous, cabangId: value }))
              }
            />
            <button
              type="button"
              className={`btn btn-primary ${styles.applyButton}`}
              onClick={applyFilters}
              disabled={loading}
            >
              {loading ? "Memuat..." : "Terapkan"}
            </button>
          </div>
          {filterError ? (
            <p className={styles.inlineError} role="alert">
              {filterError}
            </p>
          ) : null}

          {reportError ? (
            <EmptyCard>
              <div className={styles.stateBlock}>
                <p className={styles.errorText} role="alert">
                  {reportError}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadReport(applied)}
                >
                  Coba lagi
                </button>
              </div>
            </EmptyCard>
          ) : !report ? (
            <ReportSkeleton />
          ) : (
            <div className={styles.reportArea} aria-busy={loading}>
              <ReportContent report={report} />
            </div>
          )}
        </>
      )}

      {toast ? (
        <div
          className={`${styles.toast} ${
            toast.tone === "success" ? styles.toastSuccess : styles.toastError
          }`}
          role="status"
          aria-live="polite"
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}
