"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../../components/EmptyPage";
import DatePicker from "../../../../../components/DatePicker";
import DetailDialog from "./DetailDialog";
import {
  formatDateLong,
  formatDateTimeLong,
  formatRupiahTight,
  formatWeightKgId,
  todayJakarta,
} from "./format";
import { paymentBadgeClass, paymentStatusLabel } from "./labels";
import type {
  DailyReport,
  MenuItem,
  MenuPermissions,
  TransactionListItem,
} from "./types";
import styles from "../laporan-harian.module.css";
import Pagination, { usePagination } from "../../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../../lib/session-cache";
import Icon from "../../../../../components/Icon";

const MENU_CODE = "laporan-harian";

const REPORT_ERROR_FALLBACK = "Laporan belum bisa dimuat. Coba lagi.";
const TRANSACTIONS_ERROR_FALLBACK = "Transaksi belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";

type ReportState = {
  data: DailyReport | null;
  loading: boolean;
  error: string;
};

type TransactionsState = {
  items: TransactionListItem[];
  loading: boolean;
  error: string;
};

type MenuState = {
  permissions: MenuPermissions | null;
  loading: boolean;
  error: string;
};

function SummarySkeleton() {
  return (
    <>
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className={styles.summaryCard} aria-hidden="true">
          <span className={styles.skeletonLineShort} />
          <span className={styles.skeletonLineLong} />
        </div>
      ))}
    </>
  );
}

function TableSkeleton() {
  return (
    <div className={styles.tableState} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat laporan...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2, 3].map((row) => (
          <span key={row} className={styles.skeletonRow} />
        ))}
      </div>
    </div>
  );
}

export default function DailyReportClient() {
  const router = useRouter();
  const [date, setDate] = useState(() => todayJakarta());
  const [menu, setMenu] = useState<MenuState>({
    permissions: null,
    loading: true,
    error: "",
  });
  const [report, setReport] = useState<ReportState>({
    data: null,
    loading: false,
    error: "",
  });
  const [transactions, setTransactions] = useState<TransactionsState>({
    items: [],
    loading: false,
    error: "",
  });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [exporting, setExporting] = useState<"pdf" | "xlsx" | null>(null);
  const [exportError, setExportError] = useState("");
  const dailyPage = usePagination(transactions.items, 10, date);

  const redirectingRef = useRef(false);
  const loadSeqRef = useRef(0);

  const today = todayJakarta();

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout yang sudah ada supaya
    // middleware tidak memantulkan /login kembali ke halaman aplikasi.
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  const loadMenu = useCallback(async () => {
    setMenu({ permissions: null, loading: true, error: "" });
    try {
      const response = await cachedSessionFetch("/api/proxy/menu", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: MenuItem[];
        pesan?: string;
      };
      if (!response.ok) {
        setMenu({
          permissions: null,
          loading: false,
          error: payload.pesan || MENU_ERROR_FALLBACK,
        });
        return;
      }
      const item = Array.isArray(payload.data)
        ? payload.data.find((entry) => entry.kode === MENU_CODE)
        : undefined;
      setMenu({
        permissions: item?.izin ?? null,
        loading: false,
        error: "",
      });
    } catch {
      setMenu({
        permissions: null,
        loading: false,
        error: MENU_ERROR_FALLBACK,
      });
    }
  }, [redirectToLogin]);

  // Penanda urutan: jawaban tanggal lama tidak boleh menimpa tanggal baru.
  const loadDay = useCallback(
    async (day: string) => {
      const seq = loadSeqRef.current + 1;
      loadSeqRef.current = seq;
      setReport({ data: null, loading: true, error: "" });
      setTransactions({ items: [], loading: true, error: "" });

      const loadReport = async () => {
        try {
          const response = await fetch(
            `/api/proxy/reports/daily?tanggal=${encodeURIComponent(day)}`,
            { cache: "no-store" },
          );
          if (response.status === 401) {
            redirectToLogin();
            return;
          }
          const payload = (await response.json().catch(() => ({}))) as
            | DailyReport
            | { pesan?: string };
          if (loadSeqRef.current !== seq) return;
          if (!response.ok) {
            const pesan = (payload as { pesan?: string }).pesan;
            setReport({
              data: null,
              loading: false,
              error: pesan || REPORT_ERROR_FALLBACK,
            });
            return;
          }
          setReport({
            data: payload as DailyReport,
            loading: false,
            error: "",
          });
        } catch {
          if (loadSeqRef.current !== seq) return;
          setReport({
            data: null,
            loading: false,
            error: REPORT_ERROR_FALLBACK,
          });
        }
      };

      const loadTransactions = async () => {
        try {
          const response = await fetch(
            `/api/proxy/transactions?tanggal=${encodeURIComponent(day)}`,
            { cache: "no-store" },
          );
          if (response.status === 401) {
            redirectToLogin();
            return;
          }
          const payload = (await response.json().catch(() => ({}))) as {
            data?: TransactionListItem[];
            pesan?: string;
          };
          if (loadSeqRef.current !== seq) return;
          if (!response.ok) {
            setTransactions({
              items: [],
              loading: false,
              error: payload.pesan || TRANSACTIONS_ERROR_FALLBACK,
            });
            return;
          }
          setTransactions({
            items: Array.isArray(payload.data) ? payload.data : [],
            loading: false,
            error: "",
          });
        } catch {
          if (loadSeqRef.current !== seq) return;
          setTransactions({
            items: [],
            loading: false,
            error: TRANSACTIONS_ERROR_FALLBACK,
          });
        }
      };

      await Promise.all([loadReport(), loadTransactions()]);
    },
    [redirectToLogin],
  );

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  const canRead = menu.permissions?.bisaBaca ?? false;

  useEffect(() => {
    if (!canRead) return;
    void loadDay(date);
  }, [canRead, date, loadDay]);

  function handleDateChange(value: string) {
    if (!value) return;
    setDate(value > today ? today : value);
  }

  // Unduh ekspor laporan tanggal terpilih dari backend; berkasnya dibuat
  // server supaya angkanya sama persis dengan laporan di halaman ini.
  async function downloadExport(format: "pdf" | "xlsx") {
    if (exporting) return;
    setExporting(format);
    setExportError("");
    try {
      const response = await fetch(
        `/api/proxy/reports/daily/export?format=${format}&tanggal=${encodeURIComponent(date)}`,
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
        setExportError(payload.pesan || "Ekspor belum bisa dibuat. Coba lagi.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `laporan-harian-${date}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportError("Ekspor belum bisa dibuat. Coba lagi.");
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Laporan Harian"
        action={
          <div className={styles.headerActions}>
            <button
              type="button"
              className={`btn btn-secondary ${styles.actionButton}`}
              onClick={() => void downloadExport("pdf")}
              disabled={!canRead || exporting !== null}
            >
              {exporting === "pdf" ? "Membuat PDF..." : "Unduh PDF"}
            </button>
            <button
              type="button"
              className={`btn btn-secondary ${styles.actionButton}`}
              onClick={() => void downloadExport("xlsx")}
              disabled={!canRead || exporting !== null}
            >
              {exporting === "xlsx" ? "Membuat Excel..." : "Unduh Excel"}
            </button>
            <button
              type="button"
              className={`btn btn-primary ${styles.actionButton}`}
              onClick={() => window.print()}
            >
              Cetak
            </button>
          </div>
        }
      />

      {menu.loading ? (
        <section className={styles.panel} aria-busy="true">
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2].map((row) => (
              <span key={row} className={styles.skeletonRow} />
            ))}
          </div>
          <span className={styles.srOnly} role="status">
            Memuat halaman...
          </span>
        </section>
      ) : menu.error ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p role="alert" className={styles.errorText}>
              {menu.error}
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadMenu()}
            >
              Coba lagi
            </button>
          </div>
        </EmptyCard>
      ) : !canRead ? (
        <EmptyCard>
          <p>Anda tidak memiliki akses ke halaman ini.</p>
        </EmptyCard>
      ) : (
        <>
          {exportError ? (
            <p role="alert" className={styles.errorText}>
              {exportError}
            </p>
          ) : null}
          <div className={styles.dateRow}>
            <p className={styles.dateTitle}>
              {formatDateLong(date)}
              {report.data?.namaCabang ? ` (${report.data.namaCabang})` : ""}
            </p>
            <label className={styles.dateField}>
              <span>Tanggal laporan</span>
              <DatePicker
                className={styles.dateInput}
                value={date}
                max={today}
                onChange={handleDateChange}
                required
                ariaLabel="Tanggal laporan"
              />
            </label>
          </div>

          <section
            className={styles.summaryGrid}
            aria-label="Ringkasan laporan"
            aria-busy={report.loading}
          >
            {report.loading ? (
              <>
                <span className={styles.srOnly} role="status">
                  Memuat laporan...
                </span>
                <SummarySkeleton />
              </>
            ) : report.error ? (
              <div className={`${styles.summaryCard} ${styles.stateCard}`}>
                <p role="alert" className={styles.errorText}>
                  {report.error}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadDay(date)}
                >
                  Coba lagi
                </button>
              </div>
            ) : report.data ? (
              <>
                <div className={styles.summaryCard}>
                  <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="receipt" size={17} /></span><span className={styles.summaryLabel}>Total Pesanan</span></span>
                  <strong className={styles.summaryValue}>
                    {report.data.jumlahTransaksi.toLocaleString("id-ID")}
                  </strong>
                </div>
                <div className={styles.summaryCard}>
                  <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="scale" size={17} /></span><span className={styles.summaryLabel}>Kiloan / Satuan</span></span>
                  <strong className={styles.summaryValue}>
                    {formatWeightKgId(report.data.totalKg)} /{" "}
                    {report.data.totalItem.toLocaleString("id-ID")} item
                  </strong>
                </div>
                <div className={styles.summaryCard}>
                  <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="wallet" size={17} /></span><span className={styles.summaryLabel}>Pendapatan</span></span>
                  <strong className={styles.summaryValue}>
                    {report.data.pendapatanTampil ||
                      formatRupiahTight(report.data.pendapatan)}
                  </strong>
                </div>
                <div className={styles.summaryCard}>
                  <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="wallet" size={17} /></span><span className={styles.summaryLabel}>
                    Piutang ({report.data.jumlahPiutang.toLocaleString("id-ID")})
                  </span></span>
                  <strong className={styles.summaryValue}>
                    {report.data.totalPiutangTampil ||
                      formatRupiahTight(report.data.totalPiutang)}
                  </strong>
                  <span className={styles.summaryLabel}>
                    DP {formatRupiahTight(report.data.piutangDp)}, belum dibayar{" "}
                    {formatRupiahTight(report.data.piutangBelumDibayar)}
                  </span>
                </div>
              </>
            ) : null}
          </section>

          {report.data ? (
            <section
              className={`${styles.panel} ${styles.methodPanel}`}
              aria-label="Pendapatan per metode"
            >
              <h2 className={styles.methodTitle}>Pendapatan per Metode</h2>
              <ul className={styles.methodGrid}>
                {report.data.pendapatanPerMetode.map((entry) => (
                  <li key={entry.metode} className={styles.methodCard}>
                    <span className={styles.methodName}>{entry.metode}</span>
                    <strong className={styles.methodValue}>
                      {formatRupiahTight(entry.pendapatan)}
                    </strong>
                    <span className={styles.methodCount}>
                      {entry.jumlahPembayaran.toLocaleString("id-ID")} pembayaran
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section
            className={`${styles.panel} ${styles.tablePanel}`}
            aria-label="Daftar transaksi"
            aria-busy={transactions.loading}
          >
            {transactions.loading ? (
              <TableSkeleton />
            ) : transactions.error ? (
              <div className={styles.tableState}>
                <div className={styles.stateBlock}>
                  <p role="alert" className={styles.errorText}>
                    {transactions.error}
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void loadDay(date)}
                  >
                    Coba lagi
                  </button>
                </div>
              </div>
            ) : transactions.items.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>Tidak ada transaksi pada tanggal ini.</p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <table
                className={styles.table}
                aria-label="Transaksi pada tanggal terpilih"
              >
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Nomor Nota</th>
                    <th>Pelanggan</th>
                    <th>Status</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {dailyPage.pageItems.map((transaction) => (
                    <tr
                      key={transaction.idTransaksi}
                      tabIndex={0}
                      aria-label={`Buka detail transaksi ${transaction.nomorNota}`}
                      onClick={() => setSelectedId(transaction.idTransaksi)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedId(transaction.idTransaksi);
                        }
                      }}
                    >
                      <td data-label="Waktu" className={styles.timeCell}>
                        {formatDateTimeLong(transaction.tanggalMasuk)}
                      </td>
                      <td data-label="Nomor Nota" className={styles.notaCell}>
                        {transaction.nomorNota}
                      </td>
                      <td data-label="Pelanggan" className={styles.customerCell}>
                        {transaction.namaPelanggan}
                      </td>
                      <td data-label="Status" className={styles.statusCell}>
                        <span
                          className={`badge ${paymentBadgeClass(transaction.statusPembayaran)}`}
                        >
                          {paymentStatusLabel(transaction.statusPembayaran)}
                        </span>
                      </td>
                      <td data-label="Total" className={styles.totalCell}>
                        {formatRupiahTight(transaction.totalHarga)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={dailyPage.page} totalPages={dailyPage.totalPages} total={dailyPage.total} start={dailyPage.start} end={dailyPage.end} onPageChange={dailyPage.setPage} />
              </>
            )}
          </section>
        </>
      )}

      {selectedId !== null ? (
        <DetailDialog
          transactionId={selectedId}
          onClose={() => setSelectedId(null)}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
