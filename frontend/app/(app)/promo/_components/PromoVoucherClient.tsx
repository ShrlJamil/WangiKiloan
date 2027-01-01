"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import Dropdown from "../../../../components/Dropdown";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import type { MenuPermissions } from "../../../../lib/types";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import PromoDialog from "./PromoDialog";
import VoucherDialog from "./VoucherDialog";
import {
  formatPeriod,
  formatRupiahTight,
  jakartaMonthKey,
  jenisDiskonLabel,
  nilaiDiskonLabel,
  promoIsActiveNow,
  promoStatus,
  statusBadgeClass,
  statusLabel,
  todayJakarta,
  voucherSisa,
  voucherStatus,
} from "./format";
import type {
  AppConfig,
  DialogTrigger,
  MenuItem,
  Promo,
  PromotionsResponse,
  StatusFilter,
  TabKey,
  Voucher,
} from "./types";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import styles from "../promo.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import Icon from "../../../../components/Icon";
import SearchBar from "../../../../components/SearchBar";

const MENU_CODE = "promo-voucher";
const FEATURE_KEY = "promoDanVoucher";

const DATA_ERROR_FALLBACK = "Data belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";
const INACTIVE_MESSAGE = "Fitur ini tidak aktif di paket saat ini.";

const STATUS_OPTIONS = [
  { value: "", label: "Semua Status" },
  { value: "AKTIF", label: "Aktif" },
  { value: "NONAKTIF", label: "Nonaktif" },
  { value: "BERAKHIR", label: "Berakhir" },
];

type PageStatus = "loading" | "ready" | "denied" | "inactive" | "error";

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

function fallbackCopy(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  document.body.removeChild(area);
  return copied;
}

export default function PromoVoucherClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [promos, setPromos] = useState<Promo[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [tab, setTab] = useState<TabKey>("promo");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");
  const [reloadKey, setReloadKey] = useState(0);
  const [toast, setToast] = useState("");
  const [promoDialog, setPromoDialog] = useState<{ promo?: Promo } | null>(null);
  const [voucherDialogOpen, setVoucherDialogOpen] = useState(false);
  const [busyKey, setBusyKey] = useState("");

  const redirectingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const triggerRef = useRef<DialogTrigger>(null);
  const promoTabRef = useRef<HTMLButtonElement>(null);
  const voucherTabRef = useRef<HTMLButtonElement>(null);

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

  useEffect(() => {
    const controller = new AbortController();
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    const active = () =>
      loadSeqRef.current === seq && !controller.signal.aborted;

    async function load() {
      setStatus("loading");
      setStatusMessage("");
      setPermissions(null);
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

        const response = await fetch("/api/proxy/promotions", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as PromotionsResponse;
        if (!active()) return;
        if (response.status === 404) {
          setStatus("inactive");
          return;
        }
        if (response.status === 403) {
          setStatus("denied");
          return;
        }
        if (!response.ok) {
          setStatus("error");
          setStatusMessage(payload.pesan || DATA_ERROR_FALLBACK);
          return;
        }
        setPromos(Array.isArray(payload.data) ? payload.data : []);
        setVouchers(Array.isArray(payload.voucher) ? payload.voucher : []);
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

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activePromos = useMemo(
    () =>
      promos
        .filter((promo) => promoIsActiveNow(promo, today))
        .sort((a, b) => a.idPromo - b.idPromo),
    [promos, today],
  );

  const promoAktifCount = useMemo(
    () => promos.filter((promo) => promoStatus(promo, today) === "AKTIF").length,
    [promos, today],
  );

  // Sisa kuota dihitung dari promo yang aktif dan belum berakhir. Bila
  // API tidak mengirim angka kuota sama sekali, kartu disembunyikan.
  const hasBeredarData =
    promos.length === 0 ||
    promos.some((promo) => typeof promo.sisaKuota === "number");
  const voucherBeredar = useMemo(
    () =>
      promos.reduce((total, promo) => {
        if (!promoIsActiveNow(promo, today)) return total;
        if ((promo.jumlahVoucher ?? 0) <= 0) return total;
        return typeof promo.sisaKuota === "number"
          ? total + promo.sisaKuota
          : total;
      }, 0),
    [promos, today],
  );

  // Skema voucher hanya menyimpan status_pakai, bukan tanggal pemakaian.
  // dibuatPada dipakai sebagai penanda bulan karena itu satu-satunya waktu
  // yang tersedia dari API.
  const monthKey = jakartaMonthKey();
  const hasUsedMonthData =
    vouchers.length === 0 ||
    vouchers.some((voucher) => typeof voucher.dibuatPada === "string");
  const voucherTerpakaiBulanIni = useMemo(
    () =>
      vouchers.filter(
        (voucher) =>
          voucher.statusPakai &&
          voucher.dibuatPada &&
          jakartaMonthKey(voucher.dibuatPada) === monthKey,
      ).length,
    [vouchers, monthKey],
  );

  const visiblePromos = useMemo(() => {
    const query = search.trim().toLowerCase();
    return promos
      .filter((promo) => {
        if (statusFilter && promoStatus(promo, today) !== statusFilter) {
          return false;
        }
        if (query && !promo.namaPromo.toLowerCase().includes(query)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.idPromo - b.idPromo);
  }, [promos, search, statusFilter, today]);

  // Baris voucher yang sudah terpakai adalah kode individual yang menopang
  // angka Terpakai di tingkat promo. Desain menampilkan satu kode per promo,
  // jadi kode terpakai tidak dijadikan baris tabel.
  const visibleVouchers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return vouchers
      .filter((voucher) => !voucher.statusPakai)
      .filter((voucher) => {
        if (statusFilter && voucherStatus(voucher, today) !== statusFilter) {
          return false;
        }
        if (query && !voucher.kodeVoucher.toLowerCase().includes(query)) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          a.idPromo - b.idPromo || a.kodeVoucher.localeCompare(b.kodeVoucher),
      );
  }, [vouchers, search, statusFilter, today]);
  const voucherPage = usePagination(visibleVouchers, 10, `${tab}|${search}|${statusFilter}`);
  const promoPage = usePagination(visiblePromos, 10, `${tab}|${search}|${statusFilter}`);

  const hasFilter = search.trim() !== "" || statusFilter !== "";
  const emptyMessage = hasFilter
    ? "Tidak ada hasil untuk pencarian ini."
    : tab === "promo"
      ? "Belum ada promo."
      : "Belum ada voucher.";

  function changeTab(next: TabKey) {
    if (next === tab) return;
    setTab(next);
    setSearch("");
    setStatusFilter("");
    setPromoDialog(null);
    setVoucherDialogOpen(false);
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    let next: TabKey | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      next = tab === "promo" ? "voucher" : "promo";
    } else if (event.key === "Home") {
      next = "promo";
    } else if (event.key === "End") {
      next = "voucher";
    }
    if (!next) return;
    event.preventDefault();
    changeTab(next);
    (next === "promo" ? promoTabRef : voucherTabRef).current?.focus();
  }

  function rememberTrigger(trigger: DialogTrigger) {
    triggerRef.current = trigger;
  }

  function restoreTriggerFocus() {
    const trigger = triggerRef.current;
    triggerRef.current = null;
    window.requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  }

  function closePromoDialog() {
    setPromoDialog(null);
    restoreTriggerFocus();
  }

  function closeVoucherDialog() {
    setVoucherDialogOpen(false);
    restoreTriggerFocus();
  }

  function handleSaved(message: string) {
    setPromoDialog(null);
    setVoucherDialogOpen(false);
    setToast(message);
    setReloadKey((key) => key + 1);
    restoreTriggerFocus();
  }

  async function togglePromo(promo: Promo) {
    const key = `promo-${promo.idPromo}`;
    if (busyKey) return;
    setBusyKey(key);
    const nextAktif = !promo.statusAktif;
    try {
      const response = await fetch(`/api/proxy/promotions/${promo.idPromo}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statusAktif: nextAktif }),
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setToast(payload.pesan || "Status promo gagal diubah.");
        return;
      }
      setToast(nextAktif ? "Promo diaktifkan." : "Promo dinonaktifkan.");
      setReloadKey((value) => value + 1);
    } catch {
      setToast("Status promo gagal diubah. Coba lagi.");
    } finally {
      setBusyKey("");
    }
  }

  async function toggleVoucher(voucher: Voucher) {
    const key = `voucher-${voucher.idVoucher}`;
    if (busyKey) return;
    setBusyKey(key);
    const nextAktif = !voucher.statusAktif;
    try {
      const response = await fetch(
        `/api/proxy/promotions/vouchers/${voucher.idVoucher}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ statusAktif: nextAktif }),
        },
      );
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setToast(payload.pesan || "Status voucher gagal diubah.");
        return;
      }
      setToast(nextAktif ? "Voucher diaktifkan." : "Voucher dinonaktifkan.");
      setReloadKey((value) => value + 1);
    } catch {
      setToast("Status voucher gagal diubah. Coba lagi.");
    } finally {
      setBusyKey("");
    }
  }

  async function copyVoucherCode(code: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else if (!fallbackCopy(code)) {
        throw new Error("clipboard tidak tersedia");
      }
      setToast("Kode voucher tersalin.");
    } catch {
      if (fallbackCopy(code)) setToast("Kode voucher tersalin.");
      else setToast("Kode voucher gagal disalin.");
    }
  }

  function promoActions(promo: Promo): RowAction[] {
    const actions: RowAction[] = [];
    if (!permissions?.bisaUbah) return actions;
    actions.push({
      key: "edit",
      label: "Sunting",
      onSelect: (trigger) => {
        rememberTrigger(trigger);
        setPromoDialog({ promo });
      },
    });
    actions.push({
      key: "toggle",
      label: promo.statusAktif ? "Nonaktifkan" : "Aktifkan",
      onSelect: () => {
        void togglePromo(promo);
      },
    });
    return actions;
  }

  function voucherActions(voucher: Voucher): RowAction[] {
    const actions: RowAction[] = [];
    if (permissions?.bisaBaca) {
      actions.push({
        key: "copy",
        label: "Salin Kode",
        onSelect: () => {
          void copyVoucherCode(voucher.kodeVoucher);
        },
      });
    }
    if (permissions?.bisaUbah) {
      actions.push({
        key: "toggle",
        label: voucher.statusAktif ? "Nonaktifkan" : "Aktifkan",
        onSelect: () => {
          void toggleVoucher(voucher);
        },
      });
    }
    return actions;
  }

  const primaryLabel = tab === "promo" ? "Tambah Promo" : "Buat Voucher";

  return (
    <div className={styles.page}>
      <PageHeader
        title="Promo dan Voucher"
        action={
          status === "ready" && permissions?.bisaBuat ? (
            <button
              type="button"
              className={`${styles.primaryButton} ${styles.headerAction}`}
              onClick={(event) => {
                rememberTrigger(event.currentTarget);
                if (tab === "promo") setPromoDialog({});
                else setVoucherDialogOpen(true);
              }}
            >
              <Icon name="plus" size={17} /> {primaryLabel}
            </button>
          ) : undefined
        }
      />

      {toast ? (
        <p role="status" className={styles.toast}>
          {toast}
        </p>
      ) : null}

      {status === "loading" ? (
        <>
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
          <div
            className={`${styles.summaryGrid}${
              hasBeredarData && hasUsedMonthData
                ? ""
                : ` ${styles.summaryGridFew}`
            }`}
          >
            <section className={styles.summaryCard}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="percent" size={17} /></span><span className={styles.summaryLabel}>Promo Aktif</span></span>
              <strong className={styles.summaryValue}>
                {promoAktifCount}
              </strong>
            </section>
            {hasBeredarData ? (
              <section className={styles.summaryCard}>
                <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="ticket" size={17} /></span><span className={styles.summaryLabel}>Voucher Beredar</span></span>
                <strong className={styles.summaryValue}>
                  {voucherBeredar}
                </strong>
              </section>
            ) : null}
            {hasUsedMonthData ? (
              <section className={styles.summaryCard}>
                <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="ticket" size={17} /></span><span className={styles.summaryLabel}>Terpakai Bulan Ini</span></span>
                <strong className={styles.summaryValue}>
                  {voucherTerpakaiBulanIni}
                </strong>
              </section>
            ) : null}
          </div>

          <div
            className={styles.tabs}
            role="tablist"
            aria-label="Daftar promo atau voucher"
          >
            <button
              ref={promoTabRef}
              id="promo-tab"
              type="button"
              role="tab"
              aria-selected={tab === "promo"}
              aria-controls="promo-panel"
              tabIndex={tab === "promo" ? 0 : -1}
              className={`${styles.tab}${tab === "promo" ? ` ${styles.tabActive}` : ""}`}
              onClick={() => changeTab("promo")}
              onKeyDown={handleTabKeyDown}
            >
              Promo
            </button>
            <button
              ref={voucherTabRef}
              id="voucher-tab"
              type="button"
              role="tab"
              aria-selected={tab === "voucher"}
              aria-controls="voucher-panel"
              tabIndex={tab === "voucher" ? 0 : -1}
              className={`${styles.tab}${tab === "voucher" ? ` ${styles.tabActive}` : ""}`}
              onClick={() => changeTab("voucher")}
              onKeyDown={handleTabKeyDown}
            >
              Voucher
            </button>
          </div>

          <div
            id={`${tab}-panel`}
            role="tabpanel"
            aria-labelledby={`${tab}-tab`}
          >
            <div className={styles.toolbar}>
              <SearchBar
                value={search}
                onChange={setSearch}
                placeholder={tab === "promo" ? "Nama promo" : "Kode voucher"}
                label={tab === "promo" ? "Cari nama promo" : "Cari kode voucher"}
                className={styles.searchWrap}
              />
              <div className={styles.statusField}>
                <Dropdown
                  label="Status"
                  value={statusFilter}
                  options={STATUS_OPTIONS}
                  onSelect={(value) =>
                    setStatusFilter(value as StatusFilter)
                  }
                />
              </div>
            </div>

            {tab === "promo" ? (
              visiblePromos.length === 0 ? (
                <EmptyCard>
                  <p>{emptyMessage}</p>
                </EmptyCard>
              ) : (
                <section
                  className={styles.tableCard}
                  aria-label="Daftar promo"
                >
                  <>
                  <table className={`${styles.table} ${styles.promoTable}`}>
                    <thead>
                      <tr>
                        <th scope="col">Nama Promo</th>
                        <th scope="col">Jenis Diskon</th>
                        <th scope="col">Nilai</th>
                        <th scope="col">Minimal Transaksi</th>
                        <th scope="col">Masa Berlaku</th>
                        <th scope="col">Status</th>
                        <th scope="col" className={styles.actionsHeader}>
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {promoPage.pageItems.map((promo) => {
                        const promoState = promoStatus(promo, today);
                        return (
                          <tr key={promo.idPromo}>
                            <td className={styles.nameCell}>
                              {promo.namaPromo}
                            </td>
                            <td
                              className={styles.cell}
                              data-label="Diskon"
                            >
                              {jenisDiskonLabel(promo.jenisDiskon)}
                            </td>
                            <td
                              className={`${styles.cell} ${styles.nowrap}`}
                              data-label="Nilai"
                            >
                              {nilaiDiskonLabel(promo)}
                            </td>
                            <td
                              className={`${styles.cell} ${styles.nowrap}`}
                              data-label="Min. transaksi"
                            >
                              {formatRupiahTight(promo.minimalTransaksi)}
                            </td>
                            <td className={styles.cell} data-label="Berlaku">
                              {formatPeriod(
                                promo.tanggalMulai,
                                promo.tanggalBerakhir,
                              )}
                            </td>
                            <td className={styles.cell} data-label="Status">
                              <span className={statusBadgeClass(promoState)}>
                                {statusLabel(promoState)}
                              </span>
                            </td>
                            <td className={styles.actionCell}>
                              <RowActionsMenu
                                actions={promoActions(promo)}
                                label={`Aksi untuk ${promo.namaPromo}`}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
              <Pagination page={promoPage.page} totalPages={promoPage.totalPages} total={promoPage.total} start={promoPage.start} end={promoPage.end} onPageChange={promoPage.setPage} />
                  </>
                </section>
              )
            ) : visibleVouchers.length === 0 ? (
              <EmptyCard>
                <p>{emptyMessage}</p>
              </EmptyCard>
            ) : (
              <section className={styles.tableCard} aria-label="Daftar voucher">
                <>
                <table className={`${styles.table} ${styles.voucherTable}`}>
                  <thead>
                    <tr>
                      <th scope="col">Kode Voucher</th>
                      <th scope="col">Promo</th>
                      <th scope="col">Kuota</th>
                      <th scope="col">Terpakai</th>
                      <th scope="col">Sisa</th>
                      <th scope="col">Masa Berlaku</th>
                      <th scope="col">Status</th>
                      <th scope="col" className={styles.actionsHeader}>
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {voucherPage.pageItems.map((voucher) => {
                      const voucherState = voucherStatus(voucher, today);
                      const kuota =
                        voucher.kuota ?? voucher.batasPemakaian ?? "-";
                      const terpakai =
                        voucher.jumlahTerpakai ?? voucher.terpakai ?? 0;
                      return (
                        <tr key={voucher.idVoucher}>
                          <td className={styles.nameCell}>
                            {voucher.kodeVoucher}
                          </td>
                          <td className={styles.cell} data-label="Promo">
                            {voucher.namaPromo}
                          </td>
                          <td className={styles.cell} data-label="Kuota">
                            {kuota}
                          </td>
                          <td className={styles.cell} data-label="Terpakai">
                            {terpakai}
                          </td>
                          <td className={styles.cell} data-label="Sisa">
                            {voucherSisa(voucher) ?? "-"}
                          </td>
                          <td className={styles.cell} data-label="Berlaku">
                            {formatPeriod(
                              voucher.tanggalMulai,
                              voucher.tanggalBerakhir,
                            )}
                          </td>
                          <td className={styles.cell} data-label="Status">
                            <span className={statusBadgeClass(voucherState)}>
                              {statusLabel(voucherState)}
                            </span>
                          </td>
                          <td className={styles.actionCell}>
                            <RowActionsMenu
                              actions={voucherActions(voucher)}
                              label={`Aksi untuk ${voucher.kodeVoucher}`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              <Pagination page={voucherPage.page} totalPages={voucherPage.totalPages} total={voucherPage.total} start={voucherPage.start} end={voucherPage.end} onPageChange={voucherPage.setPage} />
                </>
              </section>
            )}
          </div>
        </>
      )}

      {promoDialog ? (
        <PromoDialog
          promo={promoDialog.promo}
          onClose={closePromoDialog}
          onSaved={handleSaved}
        />
      ) : null}

      {voucherDialogOpen ? (
        <VoucherDialog
          promos={activePromos}
          onClose={closeVoucherDialog}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}
