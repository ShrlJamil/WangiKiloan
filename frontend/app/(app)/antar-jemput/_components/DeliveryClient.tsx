"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import DatePicker from "../../../../components/DatePicker";
import Dropdown from "../../../../components/Dropdown";
import CancelDialog from "./CancelDialog";
import DetailDialog from "./DetailDialog";
import ScheduleFormDialog from "./ScheduleFormDialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import {
  formatNumber,
  formatRupiahTight,
  formatScheduleDate,
  formatScheduleTime,
  summarizeAddress,
  jakartaDayKey,
  jenisBadge,
  jenisLabel,
  statusJadwalBadge,
  statusJadwalLabel,
} from "./format";
import type {
  AppConfig,
  Delivery,
  MenuItem,
  MenuPermissions,
  PageStatus,
  PegawaiOption,
  Transaction,
} from "./types";
import styles from "../antarjemput.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import SearchBar from "../../../../components/SearchBar";
import Icon from "../../../../components/Icon";

const MENU_CODE = "antar-jemput";
const FEATURE_KEY = "antarJemput";
const DATA_ERROR_FALLBACK = "Data jadwal antar jemput belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";
const INACTIVE_MESSAGE = "Fitur Antar Jemput tidak aktif di paket saat ini.";

function customerAddress(delivery: Delivery): string {
  // Penjemputan berangkat dari alamat pelanggan, pengantaran menuju alamat
  // pelanggan. Kolom tabel selalu menunjukkan alamat pelanggan, bukan
  // alamat cabang di ujung perjalanan yang lain.
  if (delivery.jenis === "PENJEMPUTAN") {
    return delivery.alamatAsal || delivery.alamat || delivery.alamatTujuan;
  }
  return delivery.alamatTujuan || delivery.alamat || delivery.alamatAsal;
}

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
      {[0, 1, 2, 3].map((item) => (
        <div key={item} className={`${styles.panel} ${styles.kpiCard}`}>
          <span className={styles.skeletonLineShort} />
          <span className={styles.skeletonLineLong} />
        </div>
      ))}
    </div>
  );
}

export default function DeliveryClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [pelangganPermissions, setPelangganPermissions] =
    useState<MenuPermissions | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [deliveriesLoading, setDeliveriesLoading] = useState(true);
  const [deliveriesError, setDeliveriesError] = useState("");
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [transactionsError, setTransactionsError] = useState("");
  const [pegawai, setPegawai] = useState<PegawaiOption[]>([]);
  const [search, setSearch] = useState("");
  const [jenisFilter, setJenisFilter] = useState("SEMUA");
  const [statusFilter, setStatusFilter] = useState("SEMUA");
  const [tanggalFilter, setTanggalFilter] = useState("");
  const [formTarget, setFormTarget] = useState<{ delivery: Delivery | null } | null>(
    null,
  );
  const [detailTarget, setDetailTarget] = useState<Delivery | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Delivery | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);
  const deliveriesSeqRef = useRef(0);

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
      setPelangganPermissions(null);
      setConfig(null);
      setFormTarget(null);
      setDetailTarget(null);
      setCancelTarget(null);
      deliveriesSeqRef.current += 1;

      try {
        const [menuResponse, configResponse] = await Promise.all([
          cachedSessionFetch("/api/proxy/menu", {
            cache: "no-store",
            signal: controller.signal,
          }),
          cachedSessionFetch("/api/proxy/config", {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);
        if (menuResponse.status === 401 || configResponse.status === 401) {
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
        if (controller.signal.aborted) return;
        if (!menuResponse.ok) {
          setStatus("error");
          setStatusMessage(menuPayload.pesan || MENU_ERROR_FALLBACK);
          return;
        }
        const menuList = Array.isArray(menuPayload.data) ? menuPayload.data : [];
        const item = menuList.find((entry) => entry.kode === MENU_CODE);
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
        setPelangganPermissions(
          menuList.find((entry) => entry.kode === "pelanggan")?.izin ?? null,
        );
        setConfig(configPayload);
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

  const loadDeliveries = useCallback(async () => {
    const seq = ++deliveriesSeqRef.current;
    setDeliveriesLoading(true);
    setDeliveriesError("");
    try {
      const response = await fetch("/api/proxy/deliveries", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: Delivery[];
        pesan?: string;
      };
      if (deliveriesSeqRef.current !== seq) return;
      if (!response.ok) {
        setDeliveriesError(payload.pesan || DATA_ERROR_FALLBACK);
        return;
      }
      setDeliveries(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      if (deliveriesSeqRef.current !== seq) return;
      setDeliveriesError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      if (deliveriesSeqRef.current === seq) setDeliveriesLoading(false);
    }
  }, [redirectToLogin]);

  const loadTransactions = useCallback(async () => {
    setTransactionsError("");
    try {
      const response = await fetch("/api/proxy/transactions", {
        cache: "no-store",
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: Transaction[];
        pesan?: string;
      };
      if (!response.ok) {
        setTransactionsError(
          payload.pesan ||
            "Daftar transaksi belum bisa dimuat untuk peran ini.",
        );
        return;
      }
      setTransactions(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      setTransactionsError("Daftar transaksi belum bisa dimuat. Coba lagi.");
    }
  }, [redirectToLogin]);

  const loadPegawai = useCallback(async () => {
    try {
      const response = await fetch("/api/proxy/deliveries/couriers", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      if (!response.ok) return;
      const payload = (await response.json().catch(() => ({}))) as {
        data?: PegawaiOption[];
      };
      setPegawai(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      // Daftar kurir cadangan diambil dari jadwal yang sudah ada.
    }
  }, [redirectToLogin]);

  useEffect(() => {
    if (status !== "ready") return;
    void loadDeliveries();
    void loadTransactions();
    void loadPegawai();
  }, [status, loadDeliveries, loadTransactions, loadPegawai]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const canCreate = permissions?.bisaBuat ?? false;
  const canUpdate = permissions?.bisaUbah ?? false;
  const canCreateAddress = pelangganPermissions?.bisaBuat ?? false;

  const courierOptions = useMemo(() => {
    const map = new Map<number, PegawaiOption>();
    for (const item of pegawai) {
      if (item.statusAktif !== false) map.set(item.idPegawai, item);
    }
    for (const item of deliveries) {
      if (item.kurirId && !map.has(item.kurirId)) {
        map.set(item.kurirId, {
          idPegawai: item.kurirId,
          nama: item.namaKurir || `Pegawai ${item.kurirId}`,
          jabatan: "",
          statusAktif: true,
          daftarPeran: [],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nama.localeCompare(b.nama));
  }, [pegawai, deliveries]);

  const kpi = useMemo(() => {
    const today = jakartaDayKey(new Date());
    const hariIni = deliveries.filter(
      (item) => jakartaDayKey(item.waktuJadwal) === today,
    );
    return {
      hariIni: hariIni.length,
      penjemputan: hariIni.filter((item) => item.jenis === "PENJEMPUTAN").length,
      pengantaran: hariIni.filter((item) => item.jenis === "PENGANTARAN").length,
      dalamPerjalanan: deliveries.filter(
        (item) => item.statusJadwal === "DALAM_PERJALANAN",
      ).length,
    };
  }, [deliveries]);

  const filteredDeliveries = useMemo(() => {
    const query = search.trim().toLowerCase();
    return deliveries.filter((item) => {
      if (
        query &&
        !`${item.namaPelanggan} ${item.nomorNota}`.toLowerCase().includes(query)
      ) {
        return false;
      }
      if (jenisFilter !== "SEMUA" && item.jenis !== jenisFilter) return false;
      if (statusFilter !== "SEMUA" && item.statusJadwal !== statusFilter) {
        return false;
      }
      if (tanggalFilter && jakartaDayKey(item.waktuJadwal) !== tanggalFilter) {
        return false;
      }
      return true;
    });
  }, [deliveries, search, jenisFilter, statusFilter, tanggalFilter]);
  const deliveryPage = usePagination(filteredDeliveries, 10, `${search}|${jenisFilter}|${statusFilter}|${tanggalFilter}`);

  async function ubahStatus(delivery: Delivery, next: string) {
    setBusyId(delivery.idJadwal);
    setActionError("");
    try {
      const response = await fetch(
        `/api/proxy/deliveries/${delivery.idJadwal}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ statusJadwal: next }),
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
        setActionError(payload.pesan || "Status jadwal belum bisa diubah.");
        return;
      }
      setNotice(
        next === "DALAM_PERJALANAN"
          ? "Perjalanan dimulai."
          : next === "SELESAI"
            ? "Jadwal selesai."
            : "Status jadwal diperbarui.",
      );
      await loadDeliveries();
    } catch {
      setActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  function deliveryActions(delivery: Delivery): RowAction[] {
    if (busyId === delivery.idJadwal) return [];
    const actions: RowAction[] = [];
    const final =
      delivery.statusJadwal === "SELESAI" ||
      delivery.statusJadwal === "DIBATALKAN";
    if (canUpdate && delivery.statusJadwal === "TERJADWAL") {
      actions.push({
        key: "start",
        label: "Mulai Perjalanan",
        onSelect: () => void ubahStatus(delivery, "DALAM_PERJALANAN"),
      });
    } else if (canUpdate && delivery.statusJadwal === "DALAM_PERJALANAN") {
      actions.push({
        key: "finish",
        label: "Selesai",
        onSelect: () => void ubahStatus(delivery, "SELESAI"),
      });
    }
    actions.push({
      key: "detail",
      label: "Lihat Detail",
      onSelect: () => setDetailTarget(delivery),
    });
    if (canUpdate && !final) {
      actions.push({
        key: "edit",
        label: "Sunting Jadwal",
        onSelect: () => setFormTarget({ delivery }),
      });
      actions.push({
        key: "cancel",
        label: "Batalkan Jadwal",
        onSelect: () => setCancelTarget(delivery),
      });
    }
    return actions;
  }

  function handleSaved(message: string) {
    setFormTarget(null);
    setNotice(message);
    void loadDeliveries();
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Antar Jemput"
        action={
          status === "ready" && canCreate ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setFormTarget({ delivery: null })}
            >
              Buat Jadwal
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
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="calendar" size={17} /></span><span className={styles.kpiLabel}>Jadwal Hari Ini</span></span>
              <span className={styles.kpiValue}>{formatNumber(kpi.hariIni)}</span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="truck" size={17} /></span><span className={styles.kpiLabel}>Penjemputan</span></span>
              <span className={styles.kpiValue}>
                {formatNumber(kpi.penjemputan)}
              </span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="package-check" size={17} /></span><span className={styles.kpiLabel}>Pengantaran</span></span>
              <span className={styles.kpiValue}>
                {formatNumber(kpi.pengantaran)}
              </span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="truck" size={17} /></span><span className={styles.kpiLabel}>Dalam Perjalanan</span></span>
              <span className={styles.kpiValue}>
                {formatNumber(kpi.dalamPerjalanan)}
              </span>
            </div>
          </div>

          <div className={styles.filterBar}>
                        <SearchBar value={search} onChange={setSearch} placeholder="Pelanggan / nota" label="Cari nama pelanggan atau nomor nota" className={styles.searchField} />
            <Dropdown
              label="Jenis"
              value={jenisFilter}
              options={[
                { value: "SEMUA", label: "Semua Jenis" },
                { value: "PENJEMPUTAN", label: "Penjemputan" },
                { value: "PENGANTARAN", label: "Pengantaran" },
              ]}
              onSelect={setJenisFilter}
            />
            <Dropdown
              label="Status"
              value={statusFilter}
              options={[
                { value: "SEMUA", label: "Semua Status" },
                { value: "TERJADWAL", label: "Terjadwal" },
                { value: "DALAM_PERJALANAN", label: "Dalam Perjalanan" },
                { value: "SELESAI", label: "Selesai" },
                { value: "DIBATALKAN", label: "Dibatalkan" },
              ]}
              onSelect={setStatusFilter}
            />
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Tanggal</span>
              <DatePicker
                className={styles.dateInput}
                value={tanggalFilter}
                onChange={setTanggalFilter}
                clearable
                ariaLabel="Tanggal antar jemput"
              />
            </label>
          </div>

          {actionError ? (
            <p className={`${styles.errorText} ${styles.pageMessage}`} role="alert">
              {actionError}
            </p>
          ) : null}

          <section className={`${styles.panel} ${styles.card}`} aria-busy={deliveriesLoading}>
            {deliveriesLoading && deliveries.length === 0 ? (
              <TableSkeleton />
            ) : deliveriesError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{deliveriesError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadDeliveries()}
                >
                  Coba lagi
                </button>
              </div>
            ) : filteredDeliveries.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>Belum ada jadwal antar jemput pada filter ini</p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Daftar jadwal antar jemput">
                  <thead>
                    <tr>
                      <th>Pelanggan / Nota</th>
                      <th>Jenis</th>
                      <th>Alamat</th>
                      <th>Terjadwal</th>
                      <th>Kurir</th>
                      <th className={styles.moneyHeader}>Ongkos</th>
                      <th>Status</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveryPage.pageItems.map((item) => {
                      const fullAddress = customerAddress(item);
                      const address = summarizeAddress(fullAddress);
                      return (
                      <tr key={item.idJadwal}>
                        <td className={styles.customerCell}>
                          <span className={styles.customerName}>
                            {item.namaPelanggan}
                          </span>
                          <span className={styles.noteNumber}>
                            {item.nomorNota}
                          </span>
                        </td>
                        <td data-label="Jenis" className={styles.cell}>
                          <span className={jenisBadge(item.jenis)}>
                            {jenisLabel(item.jenis)}
                          </span>
                        </td>
                        <td
                          data-label="Alamat"
                          className={`${styles.cell} ${styles.addressCell}`}
                          title={fullAddress || undefined}
                        >
                          <span className={styles.addressSummary}>
                            <span className={styles.addressPrimary}>
                              {address.primary}
                            </span>
                            {address.secondary ? (
                              <span className={styles.addressSecondary}>
                                {address.secondary}
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td
                          data-label="Terjadwal"
                          className={`${styles.cell} ${styles.dateTimeCell}`}
                        >
                          <span className={styles.dateValue}>
                            {formatScheduleDate(item.waktuJadwal)}
                          </span>{" "}
                          <span className={styles.timeValue}>
                            {formatScheduleTime(item.waktuJadwal)}
                          </span>
                        </td>
                        <td data-label="Kurir" className={styles.cell}>
                          {item.namaKurir || "-"}
                        </td>
                        <td data-label="Ongkos" className={`${styles.cell} ${styles.moneyCell}`}>
                          {formatRupiahTight(item.ongkos)}
                        </td>
                        <td data-label="Status" className={styles.cell}>
                          <span className={statusJadwalBadge(item.statusJadwal)}>
                            {statusJadwalLabel(item.statusJadwal)}
                          </span>
                        </td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu
                            actions={deliveryActions(item)}
                            label={`Aksi jadwal ${item.nomorNota}`}
                          />
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={deliveryPage.page} totalPages={deliveryPage.totalPages} total={deliveryPage.total} start={deliveryPage.start} end={deliveryPage.end} onPageChange={deliveryPage.setPage} />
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

      {formTarget ? (
        <ScheduleFormDialog
          delivery={formTarget.delivery}
          transactions={transactions}
          transactionsError={transactionsError}
          couriers={courierOptions}
          canCreateAddress={canCreateAddress}
          onClose={() => setFormTarget(null)}
          onSaved={handleSaved}
          onUnauthorized={redirectToLogin}
        />
      ) : null}

      {detailTarget ? (
        <DetailDialog
          delivery={detailTarget}
          onClose={() => setDetailTarget(null)}
        />
      ) : null}

      {cancelTarget ? (
        <CancelDialog
          delivery={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onCancelled={() => {
            setCancelTarget(null);
            setNotice("Jadwal dibatalkan.");
            void loadDeliveries();
          }}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
