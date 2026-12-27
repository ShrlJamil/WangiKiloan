"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import { formatDateTime, formatRupiah } from "../../../../lib/format";
import PaymentDialog from "./PaymentDialog";
import ReceiptDialog from "../../transaksi/_components/ReceiptDialog";
import type { ReceiptData } from "../../transaksi/_components/types";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import { transactionStatusBadge, transactionStatusLabel } from "./labels";
import type {
  AppConfig,
  MenuItem,
  MenuPermissions,
  PaymentPayload,
  PaymentResponse,
  PaymentSubmitResult,
  Transaction,
} from "./types";
import styles from "../pengambilan.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../lib/session-cache";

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

// formatRupiah bawaan memberi spasi sesudah "Rp", tampilan halaman ini
// memakai bentuk rapat "Rp35.000" sesuai desain.
function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

function normalizePhoneDigits(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.startsWith("62") ? `0${digits.slice(2)}` : digits;
}

function verificationMatches(
  input: string,
  transaction: Transaction,
): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (
    trimmed.toLowerCase() === transaction.nomorNota.trim().toLowerCase()
  ) {
    return true;
  }
  const inputDigits = normalizePhoneDigits(trimmed);
  const phoneDigits = normalizePhoneDigits(transaction.nomorTelepon ?? "");
  return (
    inputDigits.length >= 8 &&
    phoneDigits.length >= 8 &&
    inputDigits === phoneDigits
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

export default function PickupClient({
  initialLists,
  initialPermissions,
  initialConfig,
}: {
  initialLists?: {
    ready: Transaction[];
    unpaid: Transaction[];
    pickedToday: Transaction[];
  } | null;
  initialPermissions?: MenuPermissions | null;
  initialConfig?: AppConfig | null;
}) {
  const hasInitial = Boolean(initialLists);
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>("ready");
  const [search, setSearch] = useState("");
  const [lists, setLists] = useState<ListsState>(() =>
    initialLists
      ? {
          ready: { items: filterTabItems("ready", initialLists.ready), loading: false, error: "" },
          unpaid: { items: filterTabItems("unpaid", initialLists.unpaid), loading: false, error: "" },
          pickedToday: { items: filterTabItems("pickedToday", initialLists.pickedToday), loading: false, error: "" },
        }
      : EMPTY_LISTS,
  );
  const [permissions, setPermissions] = useState<MenuPermissions | null>(initialPermissions ?? null);
  const [permissionsLoaded, setPermissionsLoaded] = useState(hasInitial);
  const [config, setConfig] = useState<AppConfig | null>(initialConfig ?? null);
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Transaction | null>(null);
  const [verification, setVerification] = useState("");
  const [panelError, setPanelError] = useState("");
  const [pickupSubmitting, setPickupSubmitting] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<Transaction | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [inspectSeq, setInspectSeq] = useState(0);

  const loadSeqRef = useRef(0);
  const redirectingRef = useRef(false);
  const panelRef = useRef<HTMLElement>(null);
  const verificationRef = useRef<HTMLInputElement>(null);
  const verificationId = useId();
  const panelTitleId = useId();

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
      loadTab("ready", "/api/proxy/transactions?status=SIAP_DIAMBIL&limit=100", seq),
      loadTab("unpaid", "/api/proxy/transactions?limit=100", seq),
      loadTab("pickedToday", "/api/proxy/transactions?status=SUDAH_DIAMBIL&limit=100", seq),
    ]);
  }, [loadTab]);

  const loadMenu = useCallback(async () => {
    try {
      const response = await cachedSessionFetch("/api/proxy/menu", { cache: "no-store" });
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
      const response = await cachedSessionFetch("/api/proxy/config", { cache: "no-store" });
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

  const initialLoadedRef = useRef(hasInitial);
  useEffect(() => {
    if (initialLoadedRef.current) {
      initialLoadedRef.current = false;
      return;
    }
    void reloadAll();
    void loadMenu();
    void loadConfig();
  }, [reloadAll, loadMenu, loadConfig]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Setelah Periksa, panel muncul di bawah tabel: gulir halus lalu
  // fokuskan kolom verifikasi tanpa menggeser posisi gulir lagi.
  useEffect(() => {
    if (inspectSeq === 0) return;
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      verificationRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inspectSeq]);

  const refreshPanel = useCallback(
    async (id: number) => {
      try {
        const response = await fetch(`/api/proxy/transactions/${id}`, {
          cache: "no-store",
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        if (!response.ok) return;
        const data = (await response.json()) as Transaction;
        setSelected((previous) =>
          previous && previous.idTransaksi === id
            ? { ...previous, ...data }
            : previous,
        );
      } catch {
        // Panel tetap memakai data terakhir yang sudah tampil.
      }
    },
    [redirectToLogin],
  );

  const activeList = lists[activeTab];
  const tabConfig =
    TAB_CONFIG.find((tab) => tab.key === activeTab) ?? TAB_CONFIG[0];

  const filteredRows = useMemo(
    () => activeList.items.filter((item) => matchesSearch(item, search)),
    [activeList.items, search],
  );
  const pickupPage = usePagination(filteredRows, 10, `${activeTab}|${search}`);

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
    if (config?.fiturOpsional?.paketLanggananDanSaldoPelanggan === true) {
      options.push({ value: "SALDO", label: "Saldo" });
    }
    return options;
  }, [config]);

  function inspect(transaction: Transaction) {
    if (selected?.idTransaksi !== transaction.idTransaksi) {
      setVerification("");
    }
    setSelected(transaction);
    setPanelError("");
    setInspectSeq((value) => value + 1);
  }

  function closePanel() {
    setSelected(null);
    setPanelError("");
  }

  function rowActions(transaction: Transaction): RowAction[] {
    if (!canRead) return [];
    return [
      {
        key: "inspect",
        label: "Periksa",
        onSelect: () => inspect(transaction),
      },
    ];
  }

  const submitPayment = useCallback(
    async (
      transaction: Transaction,
      payload: PaymentPayload,
    ): Promise<PaymentSubmitResult> => {
      try {
        const { lampiranBukti, ...paymentPayload } = payload;
        const response = await fetch(
          `/api/proxy/transactions/${transaction.idTransaksi}/payments`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(paymentPayload),
            cache: "no-store",
          },
        );
        if (response.status === 401) {
          redirectToLogin();
          return {
            ok: false,
            message: "Sesi tidak berlaku, silakan masuk kembali.",
          };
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
        if (lampiranBukti && typeof data.idPembayaran === "number") {
          const upload = await fetch("/api/proxy/attachments", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jenis: "BUKTI_BAYAR",
              pembayaranId: data.idPembayaran,
              namaBerkas: lampiranBukti.namaBerkas,
              dataUrl: lampiranBukti.dataUrl,
            }),
            cache: "no-store",
          }).catch(() => null);
          if (!upload?.ok) {
            setNotice("Pelunasan tercatat, tetapi bukti bayar belum terunggah.");
          }
        }
        setPaymentTarget(null);
        await Promise.allSettled([
          reloadAll(),
          refreshPanel(transaction.idTransaksi),
        ]);
        return { ok: true };
      } catch {
        return { ok: false, message: "Server belum bisa dihubungi. Coba lagi." };
      }
    },
    [reloadAll, redirectToLogin, refreshPanel],
  );

  const submitPickup = useCallback(async () => {
    if (!selected) return;
    const id = selected.idTransaksi;
    setPickupSubmitting(true);
    setPanelError("");
    try {
      const response = await fetch(
        `/api/proxy/transactions/${id}/pickup`,
        { method: "POST", cache: "no-store" },
      );
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setPanelError(payload.pesan || "Pengambilan belum bisa dicatat.");
        return;
      }
      setNotice(`Cucian ${selected.nomorNota} sudah diserahkan.`);
      await Promise.allSettled([reloadAll(), refreshPanel(id)]);
    } catch {
      setPanelError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setPickupSubmitting(false);
    }
  }, [selected, redirectToLogin, reloadAll, refreshPanel]);

  const selectedVerified = selected
    ? verificationMatches(verification, selected)
    : false;
  const selectedPicked = selected?.statusTransaksi === "SUDAH_DIAMBIL";
  const selectedCancelled = selected?.statusTransaksi === "DIBATALKAN";
  const selectedNotReady =
    selected?.statusTransaksi === "DITERIMA" ||
    selected?.statusTransaksi === "DIPROSES";
  const verificationLocked =
    selectedPicked || selectedCancelled || selectedNotReady;
  const canRequestPayment =
    !!selected &&
    canCreate &&
    selected.sisaTagihan > 0 &&
    !selectedCancelled &&
    !selectedPicked;
  const canConfirmPickup =
    !!selected &&
    canUpdate &&
    selectedVerified &&
    selected.statusTransaksi === "SIAP_DIAMBIL" &&
    selected.sisaTagihan === 0 &&
    !pickupSubmitting;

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
          <>
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Daftar pengambilan">
              <thead>
                <tr>
                  <th>Pelanggan / Nota</th>
                  <th>Layanan</th>
                  <th>Siap sejak</th>
                  <th className={styles.moneyHeader}>Sisa pembayaran</th>
                  <th className={styles.actionsHeader}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pickupPage.pageItems.map((transaction) => {
                  const services = transaction.namaLayanan ?? "";
                  const readySince = transaction.waktuSiapDiambil ?? "";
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
                        {formatRupiahTight(transaction.sisaTagihan)}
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
              <Pagination page={pickupPage.page} totalPages={pickupPage.totalPages} total={pickupPage.total} start={pickupPage.start} end={pickupPage.end} onPageChange={pickupPage.setPage} />
          </>
        )}
      </section>

      {selected ? (
        <section
          ref={panelRef}
          className={`${styles.panel} ${styles.confirmPanel}`}
          aria-labelledby={panelTitleId}
        >
          <div className={styles.confirmHead}>
            <h2 id={panelTitleId} className={styles.confirmTitle}>
              Konfirmasi Pengambilan
            </h2>
            <button
              type="button"
              className={styles.closeTextButton}
              onClick={closePanel}
            >
              Tutup
            </button>
          </div>

          <dl className={styles.confirmGrid}>
            <div className={styles.confirmItem}>
              <dt className={styles.confirmLabel}>Nomor nota</dt>
              <dd className={styles.confirmValue}>{selected.nomorNota}</dd>
            </div>
            <div className={styles.confirmItem}>
              <dt className={styles.confirmLabel}>Pelanggan</dt>
              <dd className={styles.confirmValue}>{selected.namaPelanggan}</dd>
            </div>
            <div className={styles.confirmItem}>
              <dt className={styles.confirmLabel}>Status</dt>
              <dd className={styles.confirmValue}>
                <span className={transactionStatusBadge(selected.statusTransaksi)}>
                  {transactionStatusLabel(selected.statusTransaksi)}
                </span>
              </dd>
            </div>
            <div className={styles.confirmItem}>
              <dt className={styles.confirmLabel}>Sisa pembayaran</dt>
              <dd
                className={`${styles.confirmValue}${selected.sisaTagihan > 0 ? ` ${styles.moneyDue}` : ""}`}
              >
                {formatRupiahTight(selected.sisaTagihan)}
              </dd>
            </div>
          </dl>

          {selectedNotReady ? (
            <p role="status" className={styles.panelStatus}>
              Pesanan belum siap diambil.
            </p>
          ) : null}
          {selectedCancelled ? (
            <p className={styles.panelStatus}>Pesanan dibatalkan.</p>
          ) : null}
          {selectedPicked && selected.waktuPengambilan ? (
            <p className={styles.panelStatus}>
              Diambil pada {formatDateTime(selected.waktuPengambilan)}
            </p>
          ) : null}

          <div className={styles.verifyBlock}>
            <label htmlFor={verificationId} className={styles.fieldLabel}>
              Verifikasi nomor nota atau nomor telepon
            </label>
            <input
              id={verificationId}
              ref={verificationRef}
              className={`${styles.input} ${styles.verifyInput}`}
              type="text"
              autoComplete="off"
              value={verification}
              onChange={(event) => setVerification(event.target.value)}
              placeholder="Ketik nomor nota / telepon pelanggan"
              disabled={verificationLocked}
            />
            {verification.trim() ? (
              <p
                role="status"
                className={
                  selectedVerified ? styles.successText : styles.errorText
                }
              >
                {selectedVerified
                  ? "Verifikasi cocok."
                  : "Verifikasi belum cocok."}
              </p>
            ) : null}
          </div>

          <div className={styles.confirmActions}>
            {canRequestPayment ? (
              <button
                type="button"
                className={styles.payOutline}
                onClick={() => setPaymentTarget(selected)}
              >
                Catat Pelunasan
              </button>
            ) : null}
            <button
              type="button"
              className={styles.payOutline}
              onClick={() => setReceiptOpen(true)}
            >
              Cetak Nota
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={selectedPicked || !canConfirmPickup}
              aria-busy={pickupSubmitting}
              onClick={() => void submitPickup()}
            >
              {selectedPicked
                ? "Pengambilan Tercatat"
                : pickupSubmitting
                  ? "Memproses..."
                  : "Konfirmasi Pengambilan"}
            </button>
          </div>

          {panelError ? (
            <p role="alert" className={`${styles.errorText} ${styles.panelError}`}>
              {panelError}
            </p>
          ) : null}
        </section>
      ) : null}

      {receiptOpen && selected ? (
        <ReceiptDialog
          nomorNota={selected.nomorNota}
          onClose={() => setReceiptOpen(false)}
          onFetch={async (preview) => {
            try {
              const response = await fetch(
                `/api/proxy/transactions/${selected.idTransaksi}/receipt${preview ? "?preview=1" : ""}`,
                { cache: "no-store" },
              );
              const data = (await response.json().catch(() => ({}))) as ReceiptData & { pesan?: string };
              if (!response.ok) return { ok: false, pesan: data.pesan || "Nota belum bisa dimuat." };
              return { ok: true, data };
            } catch {
              return { ok: false, pesan: "Server belum bisa dihubungi. Coba lagi." };
            }
          }}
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
