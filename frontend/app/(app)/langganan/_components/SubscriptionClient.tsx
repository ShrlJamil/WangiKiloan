"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import { formatDate, formatWeightKg } from "../../../../lib/format";
import PackageFormDialog from "./PackageFormDialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import TopUpDialog from "./TopUpDialog";
import { formatNumber, formatRupiahTight, statusLabel } from "./format";
import type {
  AppConfig,
  Employee,
  MenuItem,
  MenuPermissions,
  PageStatus,
  SubscriptionPackage,
  SubscriptionRow,
  SubscriptionSummary,
} from "./types";
import styles from "../langganan.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import SearchBar from "../../../../components/SearchBar";
import Icon from "../../../../components/Icon";

const MENU_CODE = "paket-langganan";
const FEATURE_KEY = "paketLanggananDanSaldoPelanggan";
const DATA_ERROR_FALLBACK = "Data paket langganan belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";
const INACTIVE_MESSAGE = "Fitur Paket Langganan tidak aktif di paket saat ini.";

type CustomerOption = {
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon: string;
};

type TopUpTarget = {
  customerId: number | null;
  packageNames: string[];
};

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat data...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2].map((row) => (
          <span key={row} className={styles.skeletonRow} />
        ))}
      </div>
    </div>
  );
}

function KpiSkeleton() {
  return (
    <div className={styles.kpiGrid} aria-hidden="true">
      {[0, 1, 2].map((item) => (
        <div key={item} className={`${styles.panel} ${styles.kpiCard}`}>
          <span className={styles.skeletonLineShort} />
          <span className={styles.skeletonLineLong} />
        </div>
      ))}
    </div>
  );
}

export default function SubscriptionClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [packages, setPackages] = useState<SubscriptionPackage[]>([]);
  const [packagesLoading, setPackagesLoading] = useState(false);
  const [packagesError, setPackagesError] = useState("");
  const [packageActionError, setPackageActionError] = useState("");
  const [busyPackageId, setBusyPackageId] = useState<number | null>(null);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [summary, setSummary] = useState<SubscriptionSummary | null>(null);
  const [subscriptionsLoading, setSubscriptionsLoading] = useState(true);
  const [subscriptionsError, setSubscriptionsError] = useState("");
  const [customerPool, setCustomerPool] = useState<Map<number, CustomerOption>>(
    new Map(),
  );
  const [search, setSearch] = useState("");
  const subscriptionPage = usePagination(subscriptions, 10, search);
  const packagePage = usePagination(packages, 10, "");
  const [packageForm, setPackageForm] = useState<{
    packageItem: SubscriptionPackage | null;
  } | null>(null);
  const [topUpTarget, setTopUpTarget] = useState<TopUpTarget | null>(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);
  const subscriptionsSeqRef = useRef(0);
  const packagesSeqRef = useRef(0);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout yang sudah ada supaya
    // middleware tidak memantulkan /login kembali ke halaman aplikasi.
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setStatus("loading");
      setStatusMessage("");
      setPermissions(null);
      setConfig(null);
      setEmployee(null);
      setPackageForm(null);
      setTopUpTarget(null);
      // Jawaban daftar lama tidak boleh menimpa pemuatan baru.
      subscriptionsSeqRef.current += 1;
      packagesSeqRef.current += 1;

      try {
        const [menuResponse, configResponse, profileResponse] = await Promise.all([
          cachedSessionFetch("/api/proxy/menu", {
            cache: "no-store",
            signal: controller.signal,
          }),
          cachedSessionFetch("/api/proxy/config", {
            cache: "no-store",
            signal: controller.signal,
          }),
          cachedSessionFetch("/api/proxy/auth/me", {
            cache: "no-store",
            signal: controller.signal,
          }),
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
          ? ((await profileResponse.json().catch(() => null)) as Employee | null)
          : null;
        if (controller.signal.aborted) return;
        if (!menuResponse.ok) {
          setStatus("error");
          setStatusMessage(menuPayload.pesan || MENU_ERROR_FALLBACK);
          return;
        }
        const item = Array.isArray(menuPayload.data)
          ? menuPayload.data.find((entry) => entry.kode === MENU_CODE)
          : undefined;
        if (!item) {
          const featureActive = configPayload?.fiturOpsional?.[FEATURE_KEY];
          setStatus(featureActive === false ? "inactive" : "denied");
          return;
        }
        if (!item.izin?.bisaBaca) {
          setStatus("denied");
          return;
        }
        setPermissions(item.izin);
        setConfig(configPayload);
        setEmployee(profilePayload);
        setStatus("ready");
      } catch {
        if (controller.signal.aborted) return;
        setStatus("error");
        setStatusMessage(MENU_ERROR_FALLBACK);
      }
    }

    void load();
    return () => controller.abort();
  }, [redirectToLogin, reloadKey]);

  const loadSubscriptions = useCallback(
    async (query: string) => {
      const seq = ++subscriptionsSeqRef.current;
      setSubscriptionsLoading(true);
      setSubscriptionsError("");
      try {
        const trimmed = query.trim();
        const url = trimmed
          ? `/api/proxy/subscriptions?q=${encodeURIComponent(trimmed)}`
          : "/api/proxy/subscriptions";
        const response = await fetch(url, { cache: "no-store" });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as {
          data?: SubscriptionRow[];
          ringkasan?: SubscriptionSummary;
          pesan?: string;
        };
        if (subscriptionsSeqRef.current !== seq) return;
        if (!response.ok) {
          setSubscriptionsError(payload.pesan || DATA_ERROR_FALLBACK);
          return;
        }
        const items = Array.isArray(payload.data) ? payload.data : [];
        setSubscriptions(items);
        setSummary(payload.ringkasan ?? null);
        setCustomerPool((previous) => {
          const next = new Map(previous);
          for (const row of items) {
            next.set(row.idPelanggan, {
              idPelanggan: row.idPelanggan,
              namaPelanggan: row.namaPelanggan,
              nomorTelepon: row.nomorTelepon,
            });
          }
          return next;
        });
      } catch {
        if (subscriptionsSeqRef.current !== seq) return;
        setSubscriptionsError("Server belum bisa dihubungi. Coba lagi.");
      } finally {
        if (subscriptionsSeqRef.current === seq) setSubscriptionsLoading(false);
      }
    },
    [redirectToLogin],
  );

  const loadPackages = useCallback(async () => {
    const seq = ++packagesSeqRef.current;
    setPackagesLoading(true);
    setPackagesError("");
    try {
      const response = await fetch("/api/proxy/subscriptions/packages", {
        cache: "no-store",
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: SubscriptionPackage[];
        pesan?: string;
      };
      if (packagesSeqRef.current !== seq) return;
      if (!response.ok) {
        setPackagesError(payload.pesan || DATA_ERROR_FALLBACK);
        return;
      }
      setPackages(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      if (packagesSeqRef.current !== seq) return;
      setPackagesError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      if (packagesSeqRef.current === seq) setPackagesLoading(false);
    }
  }, [redirectToLogin]);

  // Daftar saldo dimuat ulang saat pencarian berubah, ditunda sebentar
  // supaya tidak memanggil API tiap ketukan huruf.
  useEffect(() => {
    if (status !== "ready") return;
    const timer = window.setTimeout(
      () => void loadSubscriptions(search),
      search.trim() ? 320 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [search, status, loadSubscriptions]);

  useEffect(() => {
    if (status !== "ready") return;
    void loadPackages();
  }, [status, loadPackages]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const hakAkses = config?.fiturOpsional?.hakAksesPemilikDanPegawai === true;
  const peranList = useMemo(() => {
    if (!employee) return [];
    if (Array.isArray(employee.daftarPeran) && employee.daftarPeran.length > 0) {
      return employee.daftarPeran;
    }
    return employee.peran ? [employee.peran] : [];
  }, [employee]);
  const pengelola =
    !hakAkses ||
    peranList.includes("PEMILIK") ||
    peranList.includes("ADMIN_CABANG");

  const canCreatePackage = pengelola && (permissions?.bisaBuat ?? false);
  const canUpdatePackage = pengelola && (permissions?.bisaUbah ?? false);
  const canTopUp = permissions?.bisaBuat ?? false;

  const paymentMethods = useMemo(() => {
    const methods = [{ value: "TUNAI", label: "Tunai" }];
    if (config?.fiturOpsional?.pembayaranTransfer === true) {
      methods.push({ value: "TRANSFER", label: "Transfer" });
    }
    if (config?.fiturOpsional?.pembayaranQris === true) {
      methods.push({ value: "QRIS", label: "QRIS" });
    }
    return methods;
  }, [config]);

  const customerOptions = useMemo(
    () => Array.from(customerPool.values()),
    [customerPool],
  );

  async function togglePackage(packageItem: SubscriptionPackage) {
    setBusyPackageId(packageItem.idPaket);
    setPackageActionError("");
    try {
      const response = await fetch(
        `/api/proxy/subscriptions/packages/${packageItem.idPaket}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ statusAktif: !packageItem.statusAktif }),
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
        setPackageActionError(payload.pesan || "Status paket belum bisa diubah.");
        return;
      }
      setNotice(
        packageItem.statusAktif
          ? `${packageItem.namaPaket} dinonaktifkan.`
          : `${packageItem.namaPaket} diaktifkan.`,
      );
      await Promise.allSettled([loadPackages(), loadSubscriptions(search)]);
    } catch {
      setPackageActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setBusyPackageId(null);
    }
  }

  function packageActions(packageItem: SubscriptionPackage): RowAction[] {
    if (!canUpdatePackage || busyPackageId === packageItem.idPaket) return [];
    return [
      {
        key: "edit",
        label: "Sunting",
        onSelect: () => setPackageForm({ packageItem }),
      },
      {
        key: "toggle",
        label: packageItem.statusAktif ? "Nonaktifkan" : "Aktifkan",
        onSelect: () => void togglePackage(packageItem),
      },
    ];
  }

  function subscriptionActions(row: SubscriptionRow): RowAction[] {
    if (!canTopUp) return [];
    return [
      {
        key: "topup",
        label: "Isi Saldo",
        onSelect: () =>
          setTopUpTarget({
            customerId: row.idPelanggan,
            packageNames: row.namaPaket
              .split(",")
              .map((name) => name.trim())
              .filter(Boolean),
          }),
      },
    ];
  }

  function handlePackageSaved(message: string) {
    setPackageForm(null);
    setNotice(message);
    void loadPackages();
    void loadSubscriptions(search);
  }

  function kuotaCell(value: number) {
    const text = formatWeightKg(value);
    if (value > 0 && value <= 2) {
      return <span className="badge badge-red">{text}</span>;
    }
    if (value <= 0) return <span className="badge badge-gray">{text}</span>;
    return <>{text}</>;
  }

  function berakhirCell(row: SubscriptionRow): string {
    const value = row.tanggalBerakhirTerdekat ?? row.tanggalBerakhirTerakhir;
    return value ? formatDate(value) : "-";
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Paket Langganan"
        action={
          status === "ready" && canCreatePackage ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setPackageForm({ packageItem: null })}
            >
              Tambah Paket
            </button>
          ) : undefined
        }
      />

      {status === "loading" ? (
        <>
          <KpiSkeleton />
          <section className={`${styles.panel} ${styles.card}`}>
            <TableSkeleton />
          </section>
          <section className={`${styles.panel} ${styles.card}`}>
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
              {statusMessage || MENU_ERROR_FALLBACK}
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
          <div className={styles.kpiGrid}>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="package" size={17} /></span><span className={styles.kpiLabel}>Paket Aktif</span></span>
              <span className={styles.kpiValue}>
                {summary ? formatNumber(summary.paketAktif) : "…"}
              </span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="users" size={17} /></span><span className={styles.kpiLabel}>Pelanggan Berlangganan</span></span>
              <span className={styles.kpiValue}>
                {summary ? formatNumber(summary.pelangganBerlangganan) : "…"}
              </span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="scale" size={17} /></span><span className={styles.kpiLabel}>Sisa Kuota</span></span>
              <span className={styles.kpiValue}>
                {summary ? formatWeightKg(summary.sisaKuotaKgSemua) : "…"}
              </span>
            </div>
          </div>

          <section className={`${styles.panel} ${styles.card}`} aria-label="Definisi Paket">
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>Definisi Paket</h2>
            </div>
            {packageActionError ? (
              <p className={`${styles.errorText} ${styles.cardMessage}`} role="alert">
                {packageActionError}
              </p>
            ) : null}
            {packagesLoading && packages.length === 0 ? (
              <TableSkeleton />
            ) : packagesError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{packagesError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadPackages()}
                >
                  Coba lagi
                </button>
              </div>
            ) : packages.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>Belum ada paket langganan. Tambahkan paket pertama.</p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Definisi paket langganan">
                  <thead>
                    <tr>
                      <th>Nama Paket</th>
                      <th>Kuota</th>
                      <th>Harga</th>
                      <th>Masa Berlaku</th>
                      <th>Status</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {packagePage.pageItems.map((packageItem) => (
                      <tr key={packageItem.idPaket}>
                        <td className={styles.nameCell}>{packageItem.namaPaket}</td>
                        <td data-label="Kuota" className={styles.cell}>
                          {packageItem.kuotaKg > 0
                            ? formatWeightKg(packageItem.kuotaKg)
                            : "-"}
                          {packageItem.nilaiSaldo > 0 ? (
                            <span className={styles.cellSub}>
                              Saldo {formatRupiahTight(packageItem.nilaiSaldo)}
                            </span>
                          ) : null}
                        </td>
                        <td
                          data-label="Harga"
                          className={`${styles.cell} ${styles.moneyCell}`}
                        >
                          {formatRupiahTight(packageItem.hargaPaket)}
                        </td>
                        <td data-label="Berlaku" className={styles.cell}>
                          {packageItem.masaBerlakuHari} hari
                        </td>
                        <td data-label="Status" className={styles.cell}>
                          <span
                            className={`badge ${packageItem.statusAktif ? "badge-green" : "badge-gray"}`}
                          >
                            {packageItem.statusAktif ? "Aktif" : "Nonaktif"}
                          </span>
                        </td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu
                            actions={packageActions(packageItem)}
                            label={`Aksi paket ${packageItem.namaPaket}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={packagePage.page} totalPages={packagePage.totalPages} total={packagePage.total} start={packagePage.start} end={packagePage.end} onPageChange={packagePage.setPage} />
              </>
            )}
          </section>

          <section
            className={`${styles.panel} ${styles.card}`}
            aria-label="Saldo dan kuota pelanggan"
          >
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>Saldo dan Kuota Pelanggan</h2>
              <div className={styles.sectionTools}>
                                <SearchBar value={search} onChange={setSearch} placeholder="Pelanggan" label="Cari nama pelanggan" className={styles.searchField} />
                {canTopUp ? (
                  <button
                    type="button"
                    className={`btn btn-primary ${styles.topUpButton}`}
                    onClick={() =>
                      setTopUpTarget({ customerId: null, packageNames: [] })
                    }
                  >
                    Isi Saldo Paket
                  </button>
                ) : null}
              </div>
            </div>

            {subscriptionsLoading && subscriptions.length === 0 ? (
              <TableSkeleton />
            ) : subscriptionsError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{subscriptionsError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadSubscriptions(search)}
                >
                  Coba lagi
                </button>
              </div>
            ) : subscriptions.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>
                    {search.trim()
                      ? "Tidak ada pelanggan yang cocok dengan pencarian."
                      : "Belum ada pelanggan berlangganan."}
                  </p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <div className={styles.tableWrap} aria-busy={subscriptionsLoading}>
                <table className={styles.table} aria-label="Saldo dan kuota pelanggan">
                  <thead>
                    <tr>
                      <th>Pelanggan</th>
                      <th>Paket</th>
                      <th>Sisa Kuota</th>
                      <th>Sisa Saldo</th>
                      <th>Berakhir</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subscriptionPage.pageItems.map((row) => (
                      <tr key={row.idPelanggan}>
                        <td className={styles.nameCell}>
                          {row.namaPelanggan}
                          {row.nomorTelepon ? (
                            <span className={styles.cellSub}>{row.nomorTelepon}</span>
                          ) : null}
                        </td>
                        <td data-label="Paket" className={styles.cell}>
                          {row.namaPaket || "-"}
                          {row.status !== "AKTIF" ? (
                            <span className={styles.cellSub}>
                              <span
                                className={`badge ${row.status === "HABIS" ? "badge-amber" : "badge-gray"}`}
                              >
                                {statusLabel(row.status)}
                              </span>
                            </span>
                          ) : null}
                        </td>
                        <td data-label="Sisa Kuota" className={styles.cell}>
                          {kuotaCell(row.sisaKuotaKg)}
                        </td>
                        <td
                          data-label="Sisa Saldo"
                          className={`${styles.cell} ${styles.moneyCell}`}
                        >
                          {formatRupiahTight(row.sisaSaldo)}
                        </td>
                        <td data-label="Berakhir" className={styles.cell}>
                          {berakhirCell(row)}
                        </td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu
                            actions={subscriptionActions(row)}
                            label={`Aksi pelanggan ${row.namaPelanggan}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={subscriptionPage.page} totalPages={subscriptionPage.totalPages} total={subscriptionPage.total} start={subscriptionPage.start} end={subscriptionPage.end} onPageChange={subscriptionPage.setPage} />
              </>
            )}
          </section>
        </>
      )}

      {notice ? (
        <div
          className="toast"
          style={{ zIndex: 300 }}
          role="status"
          aria-live="polite"
        >
          {notice}
        </div>
      ) : null}

      {packageForm ? (
        <PackageFormDialog
          packageItem={packageForm.packageItem}
          onClose={() => setPackageForm(null)}
          onSaved={handlePackageSaved}
          onUnauthorized={redirectToLogin}
        />
      ) : null}

      {topUpTarget ? (
        <TopUpDialog
          customers={customerOptions}
          packages={packages}
          initialCustomerId={topUpTarget.customerId}
          initialPackageNames={topUpTarget.packageNames}
          paymentMethods={paymentMethods}
          onClose={() => setTopUpTarget(null)}
          onSuccess={() => {
            setNotice("Top up berhasil");
            void loadSubscriptions(search);
            void loadPackages();
          }}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
