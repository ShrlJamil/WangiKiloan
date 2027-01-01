"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Dropdown from "../../../../components/Dropdown";
import Icon from "../../../../components/Icon";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import type { MenuPermissions } from "../../../../lib/types";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import {
  formatDateFull,
  formatHistoryTime,
  formatNumber,
  formatRupiahTight,
  formatWhatsAppNumber,
  historyDescription,
  jakartaMonthKey,
  jenisBadgeClass,
  jenisLabel,
  pointsText,
} from "./format";
import type {
  AppConfig,
  CustomerLoyalty,
  LoyaltyCustomer,
  LoyaltyHistoryItem,
  LoyaltySummary,
  MenuItem,
  SortOrder,
} from "./types";
import styles from "../loyalitas.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import SearchBar from "../../../../components/SearchBar";

const MENU_CODE = "program-loyalitas";
const FEATURE_KEY = "programLoyalitas";

const DATA_ERROR_FALLBACK = "Data belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";
const INACTIVE_MESSAGE = "Fitur ini tidak aktif di paket saat ini.";

// Aturan tetap fitur (FR-LOY-01/02) dari docs/api.md: belum ada endpoint
// pengaturan poin, jadi angkanya tidak bisa diambil dari API.
const POINT_EARN_PER_RUPIAH = 10000;
const POINT_VALUE_RUPIAH = 100;
const MAX_REDEEM_PERCENT = 50;

const SORT_OPTIONS = [
  { value: "saldo-desc", label: "Poin Terbanyak" },
  { value: "saldo-asc", label: "Poin Tersedikit" },
  { value: "terakhir", label: "Terakhir Berubah" },
];

type PageStatus = "loading" | "ready" | "denied" | "inactive" | "error";

type CustomerHistoryState = {
  items: LoyaltyHistoryItem[];
  loading: boolean;
  error: string;
};

function SummarySkeleton() {
  return (
    <div className={styles.summaryGrid} aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <div key={index} className={styles.summaryCard}>
          <span className={styles.skeletonLineShort} />
          <span className={styles.skeletonLineLong} />
        </div>
      ))}
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat data...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2, 3].map((row) => (
          <span key={row} className={styles.skeletonRow} />
        ))}
      </div>
    </div>
  );
}

export default function LoyaltyClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [customers, setCustomers] = useState<LoyaltyCustomer[]>([]);
  const [summary, setSummary] = useState<LoyaltySummary | null>(null);
  const [history, setHistory] = useState<LoyaltyHistoryItem[]>([]);
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("saldo-desc");
  const [selectedCustomer, setSelectedCustomer] = useState<{
    id: number;
    nama: string;
  } | null>(null);
  const [customerHistory, setCustomerHistory] = useState<CustomerHistoryState>(
    { items: [], loading: false, error: "" },
  );
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const customerHistorySeqRef = useRef(0);
  const historyCardRef = useRef<HTMLElement>(null);
  const historyTitleRef = useRef<HTMLHeadingElement>(null);
  const rulesTitleId = useId();
  const historyTitleId = useId();

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout yang sudah ada supaya
    // middleware tidak memantulkan /login kembali ke halaman aplikasi.
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  const fetchFeatureActive = useCallback(
    async (signal: AbortSignal): Promise<boolean | null> => {
      try {
        const response = await cachedSessionFetch("/api/proxy/config", {
          cache: "no-store",
          signal,
        });
        if (!response.ok) return null;
        const payload = (await response.json().catch(() => ({}))) as AppConfig;
        const value = payload.fiturOpsional?.[FEATURE_KEY];
        return typeof value === "boolean" ? value : null;
      } catch {
        return null;
      }
    },
    [],
  );

  // Satu pemuatan penuh: menu dulu (izin), baru endpoint loyalitas.
  // Penanda urutan menjaga jawaban lama tidak menimpa yang baru.
  useEffect(() => {
    const controller = new AbortController();
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    const active = () => loadSeqRef.current === seq && !controller.signal.aborted;

    async function load() {
      setStatus("loading");
      setStatusMessage("");
      setPermissions(null);
      setSelectedCustomer(null);
      setCustomerHistory({ items: [], loading: false, error: "" });
      customerHistorySeqRef.current += 1;
      try {
        const menuResponse = await cachedSessionFetch("/api/proxy/menu", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (menuResponse.status === 401) {
          redirectToLogin();
          return;
        }
        const menuPayload = (await menuResponse.json().catch(() => ({}))) as {
          data?: MenuItem[];
          pesan?: string;
        };
        if (!active()) return;
        if (!menuResponse.ok) {
          setStatus("error");
          setStatusMessage(menuPayload.pesan || MENU_ERROR_FALLBACK);
          return;
        }
        const item = Array.isArray(menuPayload.data)
          ? menuPayload.data.find((entry) => entry.kode === MENU_CODE)
          : undefined;
        if (!item) {
          // Menu tidak memuat halaman ini: bedakan fitur mati dari peran
          // tanpa izin lewat konfigurasi paket, tanpa memanggil endpoint.
          const featureActive = await fetchFeatureActive(controller.signal);
          if (!active()) return;
          setStatus(featureActive === false ? "inactive" : "denied");
          return;
        }
        if (!item.izin?.bisaBaca) {
          setStatus("denied");
          return;
        }
        setPermissions(item.izin);

        const [loyaltyResponse, historyResponse] = await Promise.all([
          fetch("/api/proxy/loyalty", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/proxy/loyalty/history", {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);
        if (loyaltyResponse.status === 401 || historyResponse.status === 401) {
          redirectToLogin();
          return;
        }
        const loyaltyPayload = (await loyaltyResponse.json().catch(() => ({}))) as {
          data?: LoyaltyCustomer[];
          ringkasan?: LoyaltySummary;
          pesan?: string;
        };
        const historyPayload = (await historyResponse.json().catch(() => ({}))) as {
          data?: LoyaltyHistoryItem[];
          pesan?: string;
        };
        if (!active()) return;
        if (loyaltyResponse.status === 404 || historyResponse.status === 404) {
          setStatus("inactive");
          return;
        }
        if (loyaltyResponse.status === 403 || historyResponse.status === 403) {
          setStatus("denied");
          return;
        }
        if (!loyaltyResponse.ok) {
          setStatus("error");
          setStatusMessage(loyaltyPayload.pesan || DATA_ERROR_FALLBACK);
          return;
        }
        if (!historyResponse.ok) {
          setStatus("error");
          setStatusMessage(historyPayload.pesan || DATA_ERROR_FALLBACK);
          return;
        }
        setCustomers(
          Array.isArray(loyaltyPayload.data) ? loyaltyPayload.data : [],
        );
        setSummary(loyaltyPayload.ringkasan ?? null);
        setHistory(
          Array.isArray(historyPayload.data) ? historyPayload.data : [],
        );
        setStatus("ready");
      } catch {
        if (!active()) return;
        setStatus("error");
        setStatusMessage(DATA_ERROR_FALLBACK);
      }
    }

    void load();
    return () => controller.abort();
  }, [fetchFeatureActive, redirectToLogin, reloadKey]);

  // Riwayat per pelanggan memakai endpoint /loyalty/{customerId}.
  const loadCustomerHistory = useCallback(
    async (customerId: number) => {
      const seq = customerHistorySeqRef.current + 1;
      customerHistorySeqRef.current = seq;
      setCustomerHistory({ items: [], loading: true, error: "" });
      try {
        const response = await fetch(`/api/proxy/loyalty/${customerId}`, {
          cache: "no-store",
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as
          | (Partial<CustomerLoyalty> & { pesan?: string })
          | Record<string, never>;
        if (customerHistorySeqRef.current !== seq) return;
        if (!response.ok) {
          setCustomerHistory({
            items: [],
            loading: false,
            error:
              (payload as { pesan?: string }).pesan || DATA_ERROR_FALLBACK,
          });
          return;
        }
        const riwayat = (payload as CustomerLoyalty).riwayat;
        setCustomerHistory({
          items: Array.isArray(riwayat) ? riwayat : [],
          loading: false,
          error: "",
        });
      } catch {
        if (customerHistorySeqRef.current !== seq) return;
        setCustomerHistory({
          items: [],
          loading: false,
          error: DATA_ERROR_FALLBACK,
        });
      }
    },
    [redirectToLogin],
  );

  const selectCustomerHistory = useCallback(
    (customer: LoyaltyCustomer) => {
      setSelectedCustomer({
        id: customer.idPelanggan,
        nama: customer.namaPelanggan,
      });
      void loadCustomerHistory(customer.idPelanggan);
    },
    [loadCustomerHistory],
  );

  const clearHistoryFilter = useCallback(() => {
    customerHistorySeqRef.current += 1;
    setSelectedCustomer(null);
    setCustomerHistory({ items: [], loading: false, error: "" });
    historyTitleRef.current?.focus({ preventScroll: true });
  }, []);

  // Gulir halus ke kartu riwayat dan fokuskan judulnya setelah penyaringan.
  useEffect(() => {
    if (!selectedCustomer) return;
    const frame = window.requestAnimationFrame(() => {
      historyCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
      historyTitleRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedCustomer]);

  const customersWithPoints = customers.filter(
    (customer) => customer.saldoPoin > 0,
  ).length;

  // Ringkasan dari API; fallback dari daftar hanya bila field tidak ada.
  const pelangganBerpoin = summary?.pelangganBerpoin ?? customersWithPoints;
  const totalPoinBeredar =
    summary?.totalSaldoPoin ??
    customers.reduce((total, customer) => total + customer.saldoPoin, 0);

  // API tidak menyediakan ringkasan penukaran bulan ini, jadi dihitung
  // dari riwayat global yang sudah dimuat (tanggal API sudah WIB).
  const redeemedThisMonth = useMemo(() => {
    const monthKey = jakartaMonthKey();
    return history.reduce((total, item) => {
      if (item.jenis !== "PENUKARAN") return total;
      if (!(item.tanggal ?? "").startsWith(monthKey)) return total;
      return total + Math.abs(item.jumlahPoin ?? 0);
    }, 0);
  }, [history]);

  const visibleCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = customers
      .filter((customer) => customer.saldoPoin > 0)
      .filter(
        (customer) =>
          !query || customer.namaPelanggan.toLowerCase().includes(query),
      );
    rows.sort((a, b) => {
      if (sortOrder === "saldo-asc") {
        return (
          a.saldoPoin - b.saldoPoin ||
          a.namaPelanggan.localeCompare(b.namaPelanggan)
        );
      }
      if (sortOrder === "terakhir") {
        const left = a.riwayatTerakhirPada ?? "";
        const right = b.riwayatTerakhirPada ?? "";
        if (left !== right) return right.localeCompare(left);
        return a.namaPelanggan.localeCompare(b.namaPelanggan);
      }
      return (
        b.saldoPoin - a.saldoPoin ||
        a.namaPelanggan.localeCompare(b.namaPelanggan)
      );
    });
    return rows;
  }, [customers, search, sortOrder]);

  const displayedHistory = selectedCustomer
    ? customerHistory.items
    : history;
  const historyLoading = selectedCustomer ? customerHistory.loading : false;
  const historyError = selectedCustomer ? customerHistory.error : "";

  const loyaltyPage = usePagination(visibleCustomers, 10, `${search}|${sortOrder}`);
  const historyPage = usePagination(displayedHistory, 10, selectedCustomer?.id ?? "");
  function rowActions(customer: LoyaltyCustomer): RowAction[] {
    if (!permissions?.bisaBaca) return [];
    return [
      {
        key: "history",
        label: "Lihat Riwayat",
        onSelect: () => selectCustomerHistory(customer),
      },
    ];
  }

  return (
    <div className={styles.page}>
      <PageHeader title="Program Loyalitas" />

      {status === "loading" ? (
        <>
          <div className={styles.rulesCard} aria-hidden="true">
            <span className={styles.skeletonLineShort} />
            <span className={styles.skeletonLineLong} />
          </div>
          <SummarySkeleton />
          <section className={styles.tableCard}>
            <TableSkeleton />
          </section>
        </>
      ) : status === "denied" ? (
        <EmptyCard>
          <p>{NO_ACCESS_MESSAGE}</p>
        </EmptyCard>
      ) : status === "inactive" ? (
        <EmptyCard>
          <p>{INACTIVE_MESSAGE}</p>
        </EmptyCard>
      ) : status === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>
              {statusMessage || DATA_ERROR_FALLBACK}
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
          <section
            className={styles.rulesCard}
            aria-labelledby={rulesTitleId}
          >
            <h2 id={rulesTitleId} className={styles.rulesTitle}>
              Aturan Poin
            </h2>
            <div className={styles.rulesList}>
              <article className={styles.ruleItem}>
                <span className={styles.ruleIcon} aria-hidden="true">
                  <Icon name="star" size={20} />
                </span>
                <span className={styles.ruleText}>
                  <strong className={styles.ruleValue}>1 poin</strong>
                  <span className={styles.ruleLabel}>
                    Per {formatRupiahTight(POINT_EARN_PER_RUPIAH)} lunas
                  </span>
                </span>
              </article>
              <article className={styles.ruleItem}>
                <span className={styles.ruleIcon} aria-hidden="true">
                  <Icon name="wallet" size={20} />
                </span>
                <span className={styles.ruleText}>
                  <strong className={styles.ruleValue}>
                    {formatRupiahTight(POINT_VALUE_RUPIAH)}
                  </strong>
                  <span className={styles.ruleLabel}>Nilai tukar per poin</span>
                </span>
              </article>
              <article className={styles.ruleItem}>
                <span className={styles.ruleIcon} aria-hidden="true">
                  <Icon name="shield" size={20} />
                </span>
                <span className={styles.ruleText}>
                  <strong className={styles.ruleValue}>
                    {MAX_REDEEM_PERCENT}%
                  </strong>
                  <span className={styles.ruleLabel}>
                    Maksimal total transaksi
                  </span>
                </span>
              </article>
            </div>
          </section>

          <div className={styles.summaryGrid}>
            <section className={styles.summaryCard}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="users" size={17} /></span><span className={styles.summaryLabel}>Pelanggan Berpoin</span></span>
              <strong className={styles.summaryValue}>
                {formatNumber(pelangganBerpoin)}
              </strong>
            </section>
            <section className={styles.summaryCard}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="star" size={17} /></span><span className={styles.summaryLabel}>Total Poin Beredar</span></span>
              <strong className={styles.summaryValue}>
                {formatNumber(totalPoinBeredar)}
              </strong>
            </section>
            <section className={styles.summaryCard}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="gift" size={17} /></span><span className={styles.summaryLabel}>Ditukar Bulan Ini</span></span>
              <strong className={styles.summaryValue}>
                {formatNumber(redeemedThisMonth)}
              </strong>
            </section>
          </div>

          <div className={styles.toolbar}>
                        <SearchBar value={search} onChange={setSearch} placeholder="Pelanggan" label="Cari nama pelanggan" className={styles.searchField} />
            <div className={styles.sortField}>
              <Dropdown
                label="Urutan Poin"
                value={sortOrder}
                options={SORT_OPTIONS}
                onSelect={(value) => setSortOrder(value as SortOrder)}
              />
            </div>
          </div>

          {visibleCustomers.length === 0 ? (
            <div className={styles.emptyWrap}>
              <EmptyCard>
                <p>
                  {search.trim()
                    ? "Tidak ada hasil untuk pencarian ini."
                    : "Belum ada pelanggan yang memiliki poin."}
                </p>
              </EmptyCard>
            </div>
          ) : (
            <section className={styles.tableCard}>
              <>
              <table
                className={`${styles.table} ${styles.customerTable}`}
                aria-label="Poin pelanggan"
              >
                <thead>
                  <tr>
                    <th scope="col">Pelanggan</th>
                    <th scope="col">Nomor WhatsApp</th>
                    <th scope="col">Poin Saat Ini</th>
                    <th scope="col">Nilai Tukar</th>
                    <th scope="col">Terakhir Berubah</th>
                    <th scope="col" className={styles.actionsHeader}>
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loyaltyPage.pageItems.map((customer) => (
                    <tr key={customer.idPelanggan}>
                      <td className={styles.nameCell}>
                        <span className={styles.customerName}>
                          {customer.namaPelanggan}
                        </span>
                      </td>
                      <td className={styles.cell} data-label="WhatsApp">
                        {formatWhatsAppNumber(customer.nomorTelepon)}
                      </td>
                      <td className={styles.cell} data-label="Poin Saat Ini">
                        {formatNumber(customer.saldoPoin)} poin
                      </td>
                      <td
                        className={`${styles.cell} ${styles.moneyCell}`}
                        data-label="Nilai Tukar"
                      >
                        {formatRupiahTight(
                          customer.nilaiTukar ??
                            customer.saldoPoin * POINT_VALUE_RUPIAH,
                        )}
                      </td>
                      <td className={styles.cell} data-label="Terakhir Berubah">
                        {formatDateFull(customer.riwayatTerakhirPada)}
                      </td>
                      <td className={styles.actionCell}>
                        <RowActionsMenu
                          actions={rowActions(customer)}
                          label={`Aksi untuk ${customer.namaPelanggan}`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={loyaltyPage.page} totalPages={loyaltyPage.totalPages} total={loyaltyPage.total} start={loyaltyPage.start} end={loyaltyPage.end} onPageChange={loyaltyPage.setPage} />
              </>
            </section>
          )}

          <section
            ref={historyCardRef}
            className={styles.historyCard}
            aria-labelledby={historyTitleId}
          >
            <div className={styles.historyHead}>
              <h2
                id={historyTitleId}
                ref={historyTitleRef}
                tabIndex={-1}
                className={styles.historyTitle}
              >
                Riwayat Poin
              </h2>
              {selectedCustomer ? (
                <div className={styles.historyFilterRow}>
                  <span>Menampilkan riwayat: {selectedCustomer.nama}</span>
                  <button
                    type="button"
                    className={styles.clearFilterButton}
                    onClick={clearHistoryFilter}
                  >
                    Tampilkan semua
                  </button>
                </div>
              ) : null}
            </div>

            {historyLoading ? (
              <TableSkeleton />
            ) : historyError ? (
              <div className={styles.stateBlock} role="alert">
                <p className={styles.errorText}>{historyError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    if (selectedCustomer) {
                      void loadCustomerHistory(selectedCustomer.id);
                    } else {
                      setReloadKey((key) => key + 1);
                    }
                  }}
                >
                  Coba lagi
                </button>
              </div>
            ) : displayedHistory.length === 0 ? (
              <div className={styles.historyEmpty}>
                <EmptyCard>
                  <p>
                    {selectedCustomer
                      ? "Belum ada riwayat poin untuk pelanggan ini."
                      : "Belum ada riwayat poin."}
                  </p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <table
                className={`${styles.table} ${styles.historyTable}`}
                aria-label="Riwayat poin"
              >
                <thead>
                  <tr>
                    <th scope="col">Waktu</th>
                    <th scope="col">Pelanggan</th>
                    <th scope="col">Jenis</th>
                    <th scope="col">Poin</th>
                    <th scope="col">Keterangan</th>
                    <th scope="col">Nomor Nota</th>
                  </tr>
                </thead>
                <tbody>
                  {historyPage.pageItems.map((item) => (
                    <tr key={item.idPoin}>
                      <td className={styles.timeCell}>
                        {formatHistoryTime(item.tanggal)}
                      </td>
                      <td className={styles.cell} data-label="Pelanggan">
                        {item.namaPelanggan || "-"}
                      </td>
                      <td className={styles.cell} data-label="Jenis">
                        <span className={jenisBadgeClass(item.jenis)}>
                          {jenisLabel(item.jenis)}
                        </span>
                      </td>
                      <td className={styles.cell} data-label="Poin">
                        {pointsText(item)}
                      </td>
                      <td className={styles.cell} data-label="Keterangan">
                        {historyDescription(item)}
                      </td>
                      <td className={styles.cell} data-label="Nomor Nota">
                        {item.nomorNota || "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={historyPage.page} totalPages={historyPage.totalPages} total={historyPage.total} start={historyPage.start} end={historyPage.end} onPageChange={historyPage.setPage} />
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
