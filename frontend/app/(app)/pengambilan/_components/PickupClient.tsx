"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import { formatDateTime, formatRupiah } from "../../../../lib/format";
import ConfirmDialog from "./ConfirmDialog";
import DetailDialog from "./DetailDialog";
import PaymentDialog from "./PaymentDialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import type {
  AppConfig,
  MenuItem,
  MenuPermissions,
  PaymentPayload,
  PaymentResponse,
  PaymentStatus,
  PaymentSubmitResult,
  PickupSubmitResult,
  StatusHistoryEntry,
  Transaction,
  TransactionDetail,
} from "./types";
import styles from "../pengambilan.module.css";

type TabKey = "ready" | "unpaid" | "pickedToday";

type ListState = {
  items: Transaction[];
  loading: boolean;
  error: string;
};

type ListsState = Record<TabKey, ListState>;

const TAB_CONFIG: { key: TabKey; label: string; emptyMessage: string }[] = [
  {
    key: "ready",
    label: "Siap Diambil",
    emptyMessage: "Belum ada cucian yang siap diambil.",
  },
  {
    key: "unpaid",
    label: "Belum Lunas",
    emptyMessage: "Tidak ada tagihan yang belum lunas.",
  },
  {
    key: "pickedToday",
    label: "Sudah Diambil Hari Ini",
    emptyMessage: "Belum ada cucian yang diambil hari ini.",
  },
];

const EMPTY_LISTS: ListsState = {
  ready: { items: [], loading: true, error: "" },
  unpaid: { items: [], loading: true, error: "" },
  pickedToday: { items: [], loading: true, error: "" },
};

const LIST_ERROR_FALLBACK = "Data belum bisa dimuat. Coba lagi.";

const jakartaDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function jakartaDayKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = jakartaDateFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

function filterTabItems(tab: TabKey, items: Transaction[]): Transaction[] {
  if (tab === "ready") {
    return items.filter((item) => item.statusTransaksi === "SIAP_DIAMBIL");
  }
  if (tab === "unpaid") {
    return items.filter(
      (item) =>
        item.sisaTagihan > 0 &&
        item.statusTransaksi !== "DIBATALKAN" &&
        item.statusTransaksi !== "SUDAH_DIAMBIL",
    );
  }
  const today = jakartaDayKey(new Date());
  return items.filter(
    (item) =>
      item.waktuPengambilan !== undefined &&
      jakartaDayKey(item.waktuPengambilan) === today,
  );
}

function matchesSearch(transaction: Transaction, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;
  const textFields = [
    transaction.nomorNota,
    transaction.namaPelanggan,
    transaction.nomorTelepon ?? "",
  ].map((value) => value.toLowerCase());
  if (textFields.some((value) => value.includes(query))) return true;
  const digits = query.replace(/\D/g, "");
  if (!digits) return false;
  return (transaction.nomorTelepon ?? "").replace(/\D/g, "").includes(digits);
}

function uniqueServiceNames(detail: TransactionDetail): string {
  const names = detail.detail
    .map((line) => line.namaLayanan)
    .filter((name) => name.length > 0);
  return Array.from(new Set(names)).join(", ");
}

function lastReadyAt(history: StatusHistoryEntry[] | undefined): string {
  if (!history) return "";
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const entry = history[index];
    if (entry?.statusBaru === "SIAP_DIAMBIL") return entry.dibuatPada;
  }
  return "";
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

export default function PickupClient() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>("ready");
  const [search, setSearch] = useState("");
  const [lists, setLists] = useState<ListsState>(EMPTY_LISTS);
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [notice, setNotice] = useState("");
  const [detailTarget, setDetailTarget] = useState<Transaction | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Transaction | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<Transaction | null>(null);

  const loadSeqRef = useRef(0);
  const redirectingRef = useRef(false);
  const detailCacheRef = useRef(new Map<number, TransactionDetail | null>());
  const detailPendingRef = useRef(new Set<number>());
  const detailQueueRef = useRef<number[]>([]);
  const detailRunningRef = useRef(0);
  const detailEpochRef = useRef(0);
  const [detailTick, bumpDetail] = useReducer((value: number) => value + 1, 0);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout yang sudah ada supaya middleware
    // tidak memantulkan /login kembali ke halaman aplikasi.
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  const loadTab = useCallback(
    async (tab: TabKey, url: string, seq: number) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as {
          data?: Transaction[];
          pesan?: string;
        };
        if (seq !== loadSeqRef.current) return;
        if (!response.ok) {
          setLists((previous) => ({
            ...previous,
            [tab]: {
              items: previous[tab].items,
              loading: false,
              error: payload.pesan || LIST_ERROR_FALLBACK,
            },
          }));
          return;
        }
        const raw = Array.isArray(payload.data) ? payload.data : [];
        setLists((previous) => ({
          ...previous,
          [tab]: {
            items: filterTabItems(tab, raw),
            loading: false,
            error: "",
          },
        }));
      } catch {
        if (seq !== loadSeqRef.current) return;
        setLists((previous) => ({
          ...previous,
          [tab]: {
            items: previous[tab].items,
            loading: false,
            error: LIST_ERROR_FALLBACK,
          },
        }));
      }
    },
    [redirectToLogin],
  );

  const reloadAll = useCallback(async () => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    setLists((previous) => ({
      ready: { ...previous.ready, loading: true, error: "" },
      unpaid: { ...previous.unpaid, loading: true, error: "" },
      pickedToday: { ...previous.pickedToday, loading: true, error: "" },
    }));
    await Promise.all([
      loadTab("ready", "/api/proxy/transactions?status=SIAP_DIAMBIL", seq),
      loadTab("unpaid", "/api/proxy/transactions", seq),
      loadTab("pickedToday", "/api/proxy/transactions?status=SUDAH_DIAMBIL", seq),
    ]);
  }, [loadTab]);

  const loadMenu = useCallback(async () => {
    try {
      const response = await fetch("/api/proxy/menu", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      if (!response.ok) {
        setPermissions(null);
        setPermissionsLoaded(false);
        return;
      }
      const payload = (await response.json()) as { data?: MenuItem[] };
      const item = Array.isArray(payload.data)
        ? payload.data.find((entry) => entry.kode === "pengambilan")
        : undefined;
      setPermissions(item?.izin ?? null);
      setPermissionsLoaded(true);
    } catch {
      setPermissions(null);
      setPermissionsLoaded(false);
    }
  }, [redirectToLogin]);

  const loadConfig = useCallback(async () => {
    try {
      const response = await fetch("/api/proxy/config", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      if (!response.ok) return;
      const payload = (await response.json()) as AppConfig;
      setConfig(payload);
    } catch {
      // Biarkan hanya metode tunai yang tersedia.
    }
  }, [redirectToLogin]);

  useEffect(() => {
    void reloadAll();
    void loadMenu();
    void loadConfig();
  }, [reloadAll, loadMenu, loadConfig]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const pumpDetailQueue: () => void = useCallback(() => {
    while (
      detailRunningRef.current < 4 &&
      detailQueueRef.current.length > 0
    ) {
      const id = detailQueueRef.current.shift();
      if (id === undefined) break;
      detailRunningRef.current += 1;
      const epoch = detailEpochRef.current;
      fetch(`/api/proxy/transactions/${id}`, { cache: "no-store" })
        .then(async (response) => {
          if (response.status === 401) {
            redirectToLogin();
            return null;
          }
          if (!response.ok) return null;
          return (await response.json()) as TransactionDetail;
        })
        .then((detail) => {
          if (epoch !== detailEpochRef.current) return;
          detailCacheRef.current.set(id, detail);
        })
        .catch(() => {
          if (epoch !== detailEpochRef.current) return;
          detailCacheRef.current.set(id, null);
        })
        .finally(() => {
          detailRunningRef.current -= 1;
          bumpDetail();
          pumpDetailQueue();
        });
    }
  }, [redirectToLogin]);

  const ensureDetail = useCallback(
    (id: number) => {
      if (detailCacheRef.current.has(id) || detailPendingRef.current.has(id)) {
        return;
      }
      detailPendingRef.current.add(id);
      detailQueueRef.current.push(id);
      pumpDetailQueue();
    },
    [pumpDetailQueue],
  );

  const invalidateDetails = useCallback(() => {
    detailEpochRef.current += 1;
    detailCacheRef.current.clear();
    detailPendingRef.current.clear();
    detailQueueRef.current = [];
    bumpDetail();
  }, []);

  const activeList = lists[activeTab];
  const tabConfig =
    TAB_CONFIG.find((tab) => tab.key === activeTab) ?? TAB_CONFIG[0];

  const filteredRows = useMemo(
    () => activeList.items.filter((item) => matchesSearch(item, search)),
    [activeList.items, search],
  );

  const visibleIds = useMemo(
    () => filteredRows.map((item) => item.idTransaksi),
    [filteredRows],
  );

  useEffect(() => {
    for (const id of visibleIds) {
      if (detailCacheRef.current.has(id) || detailPendingRef.current.has(id)) {
        continue;
      }
      detailPendingRef.current.add(id);
      detailQueueRef.current.push(id);
    }
    pumpDetailQueue();
  }, [visibleIds, detailTick, pumpDetailQueue]);

  const counts: Record<TabKey, number> = {
    ready: lists.ready.items.length,
    unpaid: lists.unpaid.items.length,
    pickedToday: lists.pickedToday.items.length,
  };

  const searching = search.trim().length > 0;
  const canRead = permissions?.bisaBaca ?? !permissionsLoaded;
  const canCreate = permissions?.bisaBuat ?? false;
  const canUpdate = permissions?.bisaUbah ?? false;

  const paymentMethodOptions = useMemo(() => {
    const options = [{ value: "TUNAI", label: "Tunai" }];
    if (config?.fiturOpsional?.pembayaranTransfer === true) {
      options.push({ value: "TRANSFER", label: "Transfer" });
    }
    if (config?.fiturOpsional?.pembayaranQris === true) {
      options.push({ value: "QRIS", label: "QRIS" });
    }
    return options;
  }, [config]);

  const openDetail = useCallback(
    (transaction: Transaction) => {
      setDetailTarget(transaction);
      ensureDetail(transaction.idTransaksi);
    },
    [ensureDetail],
  );

  const openRequestPayment = useCallback((transaction: Transaction) => {
    setConfirmTarget(null);
    setPaymentTarget(transaction);
  }, []);

  const submitPickup = useCallback(
    async (transaction: Transaction): Promise<PickupSubmitResult> => {
      try {
        const response = await fetch(
          `/api/proxy/transactions/${transaction.idTransaksi}/pickup`,
          { method: "POST", cache: "no-store" },
        );
        if (response.status === 401) {
          redirectToLogin();
          return { ok: false, message: "Sesi tidak berlaku, silakan masuk kembali." };
        }
        const payload = (await response.json().catch(() => ({}))) as {
          pesan?: string;
        };
        if (!response.ok) {
          return {
            ok: false,
            message: payload.pesan || "Pengambilan belum bisa dicatat.",
          };
        }
        setConfirmTarget(null);
        setNotice(`Cucian ${transaction.nomorNota} sudah diserahkan.`);
        invalidateDetails();
        void reloadAll();
        return { ok: true };
      } catch {
        return { ok: false, message: "Server belum bisa dihubungi. Coba lagi." };
      }
    },
    [invalidateDetails, reloadAll, redirectToLogin],
  );

  const submitPayment = useCallback(
    async (
      transaction: Transaction,
      payload: PaymentPayload,
    ): Promise<PaymentSubmitResult> => {
      try {
        const response = await fetch(
          `/api/proxy/transactions/${transaction.idTransaksi}/payments`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            cache: "no-store",
          },
        );
        if (response.status === 401) {
          redirectToLogin();
          return { ok: false, message: "Sesi tidak berlaku, silakan masuk kembali." };
        }
        const data = (await response.json().catch(() => ({}))) as Partial<
          PaymentResponse
        > & { pesan?: string };
        if (!response.ok) {
          return {
            ok: false,
            message: data.pesan || "Pembayaran belum bisa dicatat.",
          };
        }
        if (
          typeof data.sisaTagihan !== "number" ||
          typeof data.statusPembayaran !== "string"
        ) {
          return { ok: false, message: "Jawaban pembayaran tidak lengkap." };
        }
        const sisaTagihan = data.sisaTagihan;
        const statusPembayaran = data.statusPembayaran as PaymentStatus;
        const totalTerbayar =
          data.totalTerbayar ?? transaction.totalTerbayar + payload.jumlahBayar;
        invalidateDetails();
        void reloadAll();
        if (sisaTagihan <= 0) {
          setPaymentTarget(null);
          setConfirmTarget({
            ...transaction,
            totalTerbayar,
            sisaTagihan,
            statusPembayaran,
          });
          return { ok: true };
        }
        setPaymentTarget((previous) => {
          if (!previous || previous.idTransaksi !== transaction.idTransaksi) {
            return previous;
          }
          return {
            ...previous,
            totalTerbayar,
            sisaTagihan,
            statusPembayaran,
          };
        });
        return {
          ok: true,
          message: `Pembayaran tercatat. Sisa tagihan ${formatRupiah(sisaTagihan)}.`,
        };
      } catch {
        return { ok: false, message: "Server belum bisa dihubungi. Coba lagi." };
      }
    },
    [invalidateDetails, reloadAll, redirectToLogin],
  );

  const fetchStatusHistory = useCallback(
    async (id: number): Promise<StatusHistoryEntry[] | null> => {
      try {
        const response = await fetch(
          `/api/proxy/transactions/${id}/status-history`,
          { cache: "no-store" },
        );
        if (response.status === 401) {
          redirectToLogin();
          return null;
        }
        if (!response.ok) return null;
        const payload = (await response.json()) as {
          data?: StatusHistoryEntry[];
        };
        return Array.isArray(payload.data) ? payload.data : [];
      } catch {
        return null;
      }
    },
    [redirectToLogin],
  );

  function rowActions(transaction: Transaction): RowAction[] {
    const actions: RowAction[] = [];
    if (canRead) {
      actions.push({
        key: "detail",
        label: "Lihat detail",
        onSelect: () => openDetail(transaction),
      });
    }
    if (canUpdate && transaction.statusTransaksi === "SIAP_DIAMBIL") {
      actions.push({
        key: "pickup",
        label: "Serahkan cucian",
        onSelect: () => setConfirmTarget(transaction),
      });
    }
    if (
      canCreate &&
      transaction.sisaTagihan > 0 &&
      transaction.statusTransaksi !== "DIBATALKAN" &&
      transaction.statusTransaksi !== "SUDAH_DIAMBIL"
    ) {
      actions.push({
        key: "pay",
        label: "Bayar pelunasan",
        onSelect: () => setPaymentTarget(transaction),
      });
    }
    return actions;
  }

  const detailEntry = detailTarget
    ? detailCacheRef.current.get(detailTarget.idTransaksi)
    : undefined;
  const detailLoading = detailTarget
    ? !detailCacheRef.current.has(detailTarget.idTransaksi)
    : false;

  return (
    <div className={styles.page}>
      <PageHeader title="Pengambilan" />

      <div className={styles.toolbar}>
        <label className={`field ${styles.searchField}`}>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari nota, nama pelanggan, atau nomor telepon"
            aria-label="Cari nota, nama pelanggan, atau nomor telepon"
          />
        </label>
      </div>

      {notice ? (
        <p role="status" className={`badge badge-green ${styles.notice}`}>
          {notice}
        </p>
      ) : null}

      <section className={styles.panel}>
        <div className={styles.tabs} role="tablist" aria-label="Filter pengambilan">
          {TAB_CONFIG.map((tab) => {
            const active = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.tab}${active ? ` ${styles.tabActive}` : ""}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <span>{tab.label}</span>
                <span
                  className={`${styles.tabCount}${active ? ` ${styles.tabCountActive}` : ""}`}
                >
                  {counts[tab.key]}
                </span>
              </button>
            );
          })}
        </div>

        {activeList.loading ? (
          <TableSkeleton />
        ) : activeList.error ? (
          <div className={styles.stateBlock} role="alert">
            <p className={styles.stateText}>{activeList.error}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void reloadAll()}
            >
              Coba lagi
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className={styles.emptyWrap}>
            <EmptyCard>
              <p>
                {searching
                  ? "Tidak ada hasil untuk pencarian ini."
                  : tabConfig.emptyMessage}
              </p>
            </EmptyCard>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Daftar pengambilan">
              <thead>
                <tr>
                  <th>Pelanggan / Nota</th>
                  <th>Layanan</th>
                  <th>Siap sejak</th>
                  <th>Sisa pembayaran</th>
                  <th className={styles.actionsHeader}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((transaction) => {
                  const detail = detailCacheRef.current.get(
                    transaction.idTransaksi,
                  );
                  const services = detail ? uniqueServiceNames(detail) : "";
                  const readySince = detail
                    ? lastReadyAt(detail.riwayatStatus)
                    : "";
                  return (
                    <tr key={transaction.idTransaksi}>
                      <td className={styles.customerCell}>
                        <span className={styles.customerName}>
                          {transaction.namaPelanggan}
                        </span>
                        <span className={styles.noteNumber}>
                          {transaction.nomorNota}
                        </span>
                      </td>
                      <td data-label="Layanan" className={styles.cell}>
                        {services || "-"}
                      </td>
                      <td data-label="Siap sejak" className={styles.cell}>
                        {readySince ? formatDateTime(readySince) : "-"}
                      </td>
                      <td
                        data-label="Sisa pembayaran"
                        className={`${styles.cell} ${styles.moneyCell}`}
                      >
                        {formatRupiah(transaction.sisaTagihan)}
                      </td>
                      <td className={styles.actionCell}>
                        <RowActionsMenu
                          actions={rowActions(transaction)}
                          label={`Aksi untuk nota ${transaction.nomorNota}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {detailTarget ? (
        <DetailDialog
          transaction={detailTarget}
          detail={detailEntry ?? null}
          detailLoading={detailLoading}
          onClose={() => setDetailTarget(null)}
          fetchStatusHistory={fetchStatusHistory}
        />
      ) : null}

      {confirmTarget ? (
        <ConfirmDialog
          transaction={confirmTarget}
          onClose={() => setConfirmTarget(null)}
          onRequestPayment={openRequestPayment}
          onConfirm={submitPickup}
        />
      ) : null}

      {paymentTarget ? (
        <PaymentDialog
          transaction={paymentTarget}
          methodOptions={paymentMethodOptions}
          onClose={() => setPaymentTarget(null)}
          onSubmit={submitPayment}
        />
      ) : null}
    </div>
  );
}
