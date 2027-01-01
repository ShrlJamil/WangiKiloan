"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import Dropdown from "../../../../components/Dropdown";
import MaterialFormDialog from "./MaterialFormDialog";
import StockMovementDialog from "./StockMovementDialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import {
  formatJumlah,
  formatKuantitas,
  formatTanggal,
  formatWaktu,
  jakartaDayKey,
} from "./format";
import type {
  AppConfig,
  InventoryItem,
  InventoryResponse,
  MenuItem,
  MenuPermissions,
  MovementResponse,
  MutationKind,
  PageStatus,
  StockMovement,
} from "./types";
import styles from "../stok.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import SearchBar from "../../../../components/SearchBar";
import Icon from "../../../../components/Icon";

const MENU_CODE = "stok-bahan";
const FEATURE_KEY = "stokBahan";
const DATA_ERROR_FALLBACK = "Data stok bahan belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";
const INACTIVE_MESSAGE = "Fitur Stok Bahan tidak aktif di paket saat ini.";
const SATUAN_BAWAAN = [
  "kg",
  "liter",
  "lembar",
  "buah",
  "pcs",
  "meter",
  "botol",
  "tablet",
];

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

export default function InventoryClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState("");
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [movementsLoading, setMovementsLoading] = useState(true);
  const [movementsError, setMovementsError] = useState("");
  const [search, setSearch] = useState("");
  const [keadaan, setKeadaan] = useState("SEMUA");
  const [bahanForm, setBahanForm] = useState<{ bahan: InventoryItem | null } | null>(
    null,
  );
  const [mutasiTarget, setMutasiTarget] = useState<{
    bahan: InventoryItem;
    jenis: MutationKind;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);
  const inventorySeqRef = useRef(0);
  const movementsSeqRef = useRef(0);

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
      setBahanForm(null);
      setMutasiTarget(null);
      inventorySeqRef.current += 1;
      movementsSeqRef.current += 1;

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

  const loadInventory = useCallback(async () => {
    const seq = ++inventorySeqRef.current;
    setInventoryLoading(true);
    setInventoryError("");
    try {
      const response = await fetch("/api/proxy/inventory", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as Partial<
        InventoryResponse
      > & { pesan?: string };
      if (inventorySeqRef.current !== seq) return;
      if (!response.ok) {
        setInventoryError(payload.pesan || DATA_ERROR_FALLBACK);
        return;
      }
      setInventory(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      if (inventorySeqRef.current !== seq) return;
      setInventoryError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      if (inventorySeqRef.current === seq) setInventoryLoading(false);
    }
  }, [redirectToLogin]);

  const loadMovements = useCallback(async () => {
    const seq = ++movementsSeqRef.current;
    setMovementsLoading(true);
    setMovementsError("");
    try {
      const response = await fetch("/api/proxy/inventory/movements", {
        cache: "no-store",
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as Partial<
        MovementResponse
      > & { pesan?: string };
      if (movementsSeqRef.current !== seq) return;
      if (!response.ok) {
        setMovementsError(payload.pesan || "Riwayat mutasi belum bisa dimuat.");
        return;
      }
      setMovements(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      if (movementsSeqRef.current !== seq) return;
      setMovementsError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      if (movementsSeqRef.current === seq) setMovementsLoading(false);
    }
  }, [redirectToLogin]);

  useEffect(() => {
    if (status !== "ready") return;
    void loadInventory();
    void loadMovements();
  }, [status, loadInventory, loadMovements]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const canCreate = permissions?.bisaBuat ?? false;
  const canUpdate = permissions?.bisaUbah ?? false;

  const satuanOptions = useMemo(() => {
    const set = new Set(SATUAN_BAWAAN);
    for (const item of inventory) {
      if (item.satuan?.trim()) set.add(item.satuan.trim());
    }
    return Array.from(set);
  }, [inventory]);

  const perluIsiUlang = useMemo(
    () => inventory.filter((item) => item.perluIsiUlang).length,
    [inventory],
  );

  const mutasiHariIni = useMemo(() => {
    const today = jakartaDayKey(new Date());
    return movements.filter((item) => jakartaDayKey(item.dibuatPada) === today)
      .length;
  }, [movements]);

  const filteredInventory = useMemo(() => {
    const query = search.trim().toLowerCase();
    return inventory.filter((item) => {
      if (query && !item.namaBahan.toLowerCase().includes(query)) return false;
      if (keadaan === "AMAN" && item.perluIsiUlang) return false;
      if (keadaan === "PERLU" && !item.perluIsiUlang) return false;
      return true;
    });
  }, [inventory, search, keadaan]);

  const movementPage = usePagination(movements, 10, "");
  const inventoryPage = usePagination(filteredInventory, 10, `${search}|${keadaan}`);

  function bahanActions(item: InventoryItem): RowAction[] {
    if (!canUpdate) return [];
    return [
      {
        key: "masuk",
        label: "Stok Masuk",
        onSelect: () => setMutasiTarget({ bahan: item, jenis: "MASUK" }),
      },
      {
        key: "keluar",
        label: "Stok Keluar",
        onSelect: () => setMutasiTarget({ bahan: item, jenis: "KELUAR" }),
      },
      {
        key: "edit",
        label: "Sunting Bahan",
        onSelect: () => setBahanForm({ bahan: item }),
      },
    ];
  }

  function handleBahanSaved() {
    setBahanForm(null);
    setNotice("Bahan berhasil disimpan");
    void loadInventory();
  }

  function handleMutasiSaved() {
    setMutasiTarget(null);
    setNotice("Mutasi stok berhasil dicatat");
    void loadInventory();
    void loadMovements();
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Stok Bahan"
        action={
          status === "ready" && canCreate ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setBahanForm({ bahan: null })}
            >
              Tambah Bahan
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
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="boxes" size={17} /></span><span className={styles.kpiLabel}>Jenis Bahan</span></span>
              <span className={styles.kpiValue}>
                {inventoryLoading && inventory.length === 0
                  ? "…"
                  : formatJumlah(inventory.length)}
              </span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="alert" size={17} /></span><span className={styles.kpiLabel}>Perlu Isi Ulang</span></span>
              <span className={styles.kpiValue}>
                {inventoryLoading && inventory.length === 0
                  ? "…"
                  : formatJumlah(perluIsiUlang)}
              </span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="refresh" size={17} /></span><span className={styles.kpiLabel}>Mutasi Hari Ini</span></span>
              <span className={styles.kpiValue}>
                {movementsLoading && movements.length === 0
                  ? "…"
                  : movementsError
                    ? "-"
                    : formatJumlah(mutasiHariIni)}
              </span>
            </div>
          </div>

          <div className={styles.filterBar}>
                        <SearchBar value={search} onChange={setSearch} placeholder="Bahan" label="Cari nama bahan" className={styles.searchField} />
            <Dropdown
              label="Keadaan"
              value={keadaan}
              options={[
                { value: "SEMUA", label: "Semua" },
                { value: "AMAN", label: "Aman" },
                { value: "PERLU", label: "Perlu Isi Ulang" },
              ]}
              onSelect={setKeadaan}
            />
          </div>

          <section className={`${styles.panel} ${styles.card}`} aria-label="Tabel bahan">
            {inventoryLoading && inventory.length === 0 ? (
              <TableSkeleton />
            ) : inventoryError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{inventoryError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadInventory()}
                >
                  Coba lagi
                </button>
              </div>
            ) : filteredInventory.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>
                    {inventory.length === 0
                      ? "Belum ada bahan. Tambahkan bahan pertama lewat tombol Tambah Bahan."
                      : "Belum ada bahan pada filter ini"}
                  </p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <div className={styles.tableWrap} aria-busy={inventoryLoading}>
                <table className={styles.table} aria-label="Daftar bahan">
                  <thead>
                    <tr>
                      <th>Nama Bahan</th>
                      <th>Jumlah</th>
                      <th>Satuan</th>
                      <th>Ambang Isi Ulang</th>
                      <th>Keadaan</th>
                      <th>Terakhir Berubah</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventoryPage.pageItems.map((item) => (
                      <tr key={item.idBahan}>
                        <td className={styles.nameCell}>
                          {item.namaBahan}
                          {item.namaCabang ? (
                            <span className={styles.cellSub}>{item.namaCabang}</span>
                          ) : null}
                        </td>
                        <td data-label="Jumlah" className={styles.cell}>
                          {formatJumlah(item.jumlahStok)}
                        </td>
                        <td data-label="Satuan" className={styles.cell}>
                          {item.satuan}
                        </td>
                        <td data-label="Ambang Isi Ulang" className={styles.cell}>
                          {formatKuantitas(item.batasMinimum, item.satuan)}
                        </td>
                        <td data-label="Keadaan" className={styles.cell}>
                          <span
                            className={`badge ${item.perluIsiUlang ? "badge-red" : "badge-green"}`}
                          >
                            {item.perluIsiUlang ? "Perlu Isi Ulang" : "Aman"}
                          </span>
                        </td>
                        <td data-label="Terakhir Berubah" className={styles.cell}>
                          {formatTanggal(
                            item.mutasiTerakhirPada ?? item.diperbaruiPada,
                          )}
                        </td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu
                            actions={bahanActions(item)}
                            label={`Aksi bahan ${item.namaBahan}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={inventoryPage.page} totalPages={inventoryPage.totalPages} total={inventoryPage.total} start={inventoryPage.start} end={inventoryPage.end} onPageChange={inventoryPage.setPage} />
              </>
            )}
          </section>

          <section
            className={`${styles.panel} ${styles.card}`}
            aria-label="Riwayat mutasi stok"
          >
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>Riwayat Mutasi Stok</h2>
            </div>
            {movementsLoading && movements.length === 0 ? (
              <TableSkeleton />
            ) : movementsError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{movementsError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadMovements()}
                >
                  Coba lagi
                </button>
              </div>
            ) : movements.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>Belum ada mutasi stok.</p>
                </EmptyCard>
              </div>
            ) : (
              <>
                <div className={styles.tableWrap} aria-busy={movementsLoading}>
                  <table className={styles.table} aria-label="Riwayat mutasi stok">
                    <thead>
                      <tr>
                        <th>Waktu</th>
                        <th>Bahan</th>
                        <th>Jenis</th>
                        <th>Jumlah</th>
                        <th>Catatan</th>
                        <th>Dicatat Oleh</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movementPage.pageItems.map((item) => (
                        <tr key={item.idMutasi}>
                          <td data-label="Waktu" className={styles.cell}>
                            {formatWaktu(item.dibuatPada)}
                          </td>
                          <td className={styles.nameCell}>{item.namaBahan}</td>
                          <td data-label="Jenis" className={styles.cell}>
                            <span
                              className={`badge ${item.jenis === "MASUK" ? "badge-green" : "badge-amber"}`}
                            >
                              {item.jenis === "MASUK" ? "Masuk" : "Keluar"}
                            </span>
                          </td>
                          <td data-label="Jumlah" className={styles.cell}>
                            {item.jenis === "MASUK" ? "tambah" : "kurang"}{" "}
                            {formatKuantitas(item.jumlah, item.satuan)}
                          </td>
                          <td data-label="Catatan" className={styles.cell}>
                            {item.keterangan || "-"}
                          </td>
                          <td data-label="Dicatat Oleh" className={styles.cell}>
                            {item.dicatatOleh || item.namaPegawai || "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              <Pagination page={movementPage.page} totalPages={movementPage.totalPages} total={movementPage.total} start={movementPage.start} end={movementPage.end} onPageChange={movementPage.setPage} />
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

      {bahanForm ? (
        <MaterialFormDialog
          bahan={bahanForm.bahan}
          satuanOptions={satuanOptions}
          onClose={() => setBahanForm(null)}
          onSaved={handleBahanSaved}
          onUnauthorized={redirectToLogin}
        />
      ) : null}

      {mutasiTarget ? (
        <StockMovementDialog
          bahan={mutasiTarget.bahan}
          jenis={mutasiTarget.jenis}
          onClose={() => setMutasiTarget(null)}
          onSaved={handleMutasiSaved}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
