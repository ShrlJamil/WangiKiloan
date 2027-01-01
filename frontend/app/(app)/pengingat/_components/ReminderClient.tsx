"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import Dropdown from "../../../../components/Dropdown";
import {
  formatPhoneDisplay,
  formatTableDate,
  formatTableTime,
  formatRupiahTight,
  jakartaDayKey,
  paymentStatusLabel,
  paymentStatusTone,
  waitingPillTone,
} from "./format";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import WhatsAppDialog from "./WhatsAppDialog";
import type {
  AppConfig,
  MenuItem,
  MenuPermissions,
  ReminderItem,
  ReminderSummary,
  RemindersResponse,
  WhatsAppHistoryResponse,
  WhatsAppMessage,
} from "./types";
import styles from "../pengingat.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import SearchBar from "../../../../components/SearchBar";
import Icon from "../../../../components/Icon";

type Gate = "loading" | "ready" | "inactive" | "noaccess" | "error";

type ReminderState = {
  items: ReminderItem[];
  summary: ReminderSummary | null;
  batasHari: number | null;
  loading: boolean;
  error: string;
};

type HistoryState = {
  items: WhatsAppMessage[];
  loading: boolean;
  error: string;
};

const LIST_ERROR_FALLBACK = "Data belum bisa dimuat. Coba lagi.";

const EMPTY_REMINDERS: ReminderState = {
  items: [],
  summary: null,
  batasHari: null,
  loading: true,
  error: "",
};

const EMPTY_HISTORY: HistoryState = {
  items: [],
  loading: true,
  error: "",
};

const WAIT_FILTER_OPTIONS = [
  { value: "all", label: "Semua" },
  { value: "lt7", label: "Kurang dari 7 hari" },
  { value: "gte7", label: "7 hari atau lebih" },
];

// Cadangan bila ringkasan API tidak tersedia: hitung pesan terkirim yang
// tanggalnya hari ini di zona Asia/Jakarta.
function countSentToday(messages: WhatsAppMessage[]): number {
  const today = jakartaDayKey(new Date());
  return messages.filter(
    (message) =>
      message.status === "TERKIRIM" &&
      jakartaDayKey(
        message.terkirimPada ?? message.waktuKirim ?? message.dibuatPada,
      ) === today,
  ).length;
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

export default function ReminderClient() {
  const router = useRouter();
  const [gate, setGate] = useState<Gate>("loading");
  const [gateError, setGateError] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [reminders, setReminders] = useState<ReminderState>(EMPTY_REMINDERS);
  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const [search, setSearch] = useState("");
  const [waitFilter, setWaitFilter] = useState("all");
  const [limitInput, setLimitInput] = useState("");
  const [limitSaving, setLimitSaving] = useState(false);
  const [limitError, setLimitError] = useState("");
  const [toast, setToast] = useState("");
  const [dialogItem, setDialogItem] = useState<ReminderItem | null>(null);

  const remindersSeq = useRef(0);
  const historySeq = useRef(0);
  const redirectingRef = useRef(false);
  const dialogTriggerRef = useRef<HTMLButtonElement | null>(null);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout yang sudah ada supaya
    // middleware tidak memantulkan /login kembali ke halaman aplikasi.
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  const loadReminders = useCallback(async () => {
    const seq = remindersSeq.current + 1;
    remindersSeq.current = seq;
    setReminders((previous) => ({ ...previous, loading: true, error: "" }));
    try {
      const response = await fetch("/api/proxy/reminders", {
        cache: "no-store",
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as Partial<
        RemindersResponse
      > & { pesan?: string };
      if (seq !== remindersSeq.current) return;
      if (response.status === 404) {
        setGate("inactive");
        return;
      }
      if (!response.ok) {
        setReminders((previous) => ({
          ...previous,
          loading: false,
          error: payload.pesan || LIST_ERROR_FALLBACK,
        }));
        return;
      }
      setReminders({
        items: Array.isArray(payload.data) ? payload.data : [],
        summary: payload.ringkasan ?? null,
        batasHari:
          typeof payload.batasHari === "number" ? payload.batasHari : null,
        loading: false,
        error: "",
      });
    } catch {
      if (seq !== remindersSeq.current) return;
      setReminders((previous) => ({
        ...previous,
        loading: false,
        error: LIST_ERROR_FALLBACK,
      }));
    }
  }, [redirectToLogin]);

  const loadHistory = useCallback(async () => {
    const seq = historySeq.current + 1;
    historySeq.current = seq;
    setHistory((previous) => ({ ...previous, loading: true, error: "" }));
    try {
      const response = await fetch(
        "/api/proxy/notifications/whatsapp?jenis=SIAP_DIAMBIL&limit=20",
        { cache: "no-store" },
      );
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as Partial<
        WhatsAppHistoryResponse
      > & { pesan?: string };
      if (seq !== historySeq.current) return;
      if (!response.ok) {
        setHistory((previous) => ({
          ...previous,
          loading: false,
          error: payload.pesan || LIST_ERROR_FALLBACK,
        }));
        return;
      }
      setHistory({
        items: Array.isArray(payload.data) ? payload.data : [],
        loading: false,
        error: "",
      });
    } catch {
      if (seq !== historySeq.current) return;
      setHistory((previous) => ({
        ...previous,
        loading: false,
        error: LIST_ERROR_FALLBACK,
      }));
    }
  }, [redirectToLogin]);

  const reloadAll = useCallback(async () => {
    await Promise.all([loadReminders(), loadHistory()]);
  }, [loadReminders, loadHistory]);

  const loadGate = useCallback(async () => {
    setGate("loading");
    setGateError("");
    try {
      const [menuResponse, configResponse] = await Promise.all([
        cachedSessionFetch("/api/proxy/menu", { cache: "no-store" }),
        cachedSessionFetch("/api/proxy/config", { cache: "no-store" }),
      ]);
      if (menuResponse.status === 401 || configResponse.status === 401) {
        redirectToLogin();
        return;
      }
      if (!menuResponse.ok) {
        setGate("error");
        setGateError(LIST_ERROR_FALLBACK);
        return;
      }
      const menuPayload = (await menuResponse.json().catch(() => ({}))) as {
        data?: MenuItem[];
      };
      const menu = Array.isArray(menuPayload.data) ? menuPayload.data : [];
      let config: AppConfig | null = null;
      if (configResponse.ok) {
        config = (await configResponse
          .json()
          .catch(() => null)) as AppConfig | null;
      }
      const featureFlag = config?.fiturOpsional?.pengingatPelanggan;
      if (featureFlag === false) {
        setGate("inactive");
        return;
      }
      const item = menu.find((entry) => entry.kode === "pengingat");
      if (!item) {
        // Menu tidak memuat halaman ini: paket tanpa fitur, atau peran
        // tanpa akses. Config membedakan keduanya bila tersedia.
        setGate(config && featureFlag === true ? "noaccess" : "inactive");
        return;
      }
      setPermissions(item.izin ?? null);
      if (!(item.izin?.bisaBaca ?? false)) {
        setGate("noaccess");
        return;
      }
      setGate("ready");
      void reloadAll();
    } catch {
      setGate("error");
      setGateError(LIST_ERROR_FALLBACK);
    }
  }, [redirectToLogin, reloadAll]);

  useEffect(() => {
    void loadGate();
  }, [loadGate]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const batasHari = reminders.batasHari;
  useEffect(() => {
    if (batasHari !== null) setLimitInput(String(batasHari));
  }, [batasHari]);

  const rows = reminders.items;
  const summary = reminders.summary;

  const perluDiingatkan = summary?.totalPengingat ?? rows.length;
  const menungguTerlama =
    rows.length === 0
      ? "-"
      : `${summary?.hariMenungguTerlama ?? Math.max(...rows.map((row) => row.hariMenunggu))} hari`;
  const terkirimHariIni =
    summary?.sudahDiingatkanHariIni ?? countSentToday(history.items);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      const matchSearch =
        !query ||
        row.namaPelanggan.toLowerCase().includes(query) ||
        row.nomorNota.toLowerCase().includes(query);
      const matchWait =
        waitFilter === "all" ||
        (waitFilter === "lt7" && row.hariMenunggu < 7) ||
        (waitFilter === "gte7" && row.hariMenunggu >= 7);
      return matchSearch && matchWait;
    });
  }, [rows, search, waitFilter]);
  const messagePage = usePagination(history.items, 10, "");
  const reminderPage = usePagination(filteredRows, 10, `${search}|${waitFilter}`);

  const hasClientFilter = search.trim().length > 0 || waitFilter !== "all";

  const canUpdate = permissions?.bisaUbah ?? false;
  const limitNumber = Number(limitInput);
  const limitValid = /^\d+$/.test(limitInput) && limitNumber >= 1;
  const limitChanged = batasHari !== null && limitNumber !== batasHari;

  async function saveLimit() {
    if (!limitValid || !limitChanged || limitSaving) return;
    setLimitSaving(true);
    setLimitError("");
    try {
      const response = await fetch(
        "/api/proxy/pengaturan/pengingat.batasHari",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nilai: limitNumber }),
          cache: "no-store",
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
        setLimitError(payload.pesan || "Batas hari belum bisa disimpan.");
        return;
      }
      setToast("Batas hari pengingat disimpan.");
      await loadReminders();
    } catch {
      setLimitError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setLimitSaving(false);
    }
  }

  function openDialog(item: ReminderItem, trigger: HTMLButtonElement | null) {
    dialogTriggerRef.current = trigger;
    setDialogItem(item);
  }

  function closeDialog() {
    setDialogItem(null);
    dialogTriggerRef.current?.focus();
  }

  function rowActions(item: ReminderItem): RowAction[] {
    if (!canUpdate) return [];
    return [
      {
        key: "send",
        label: "Kirim Pengingat",
        onSelect: (trigger) => openDialog(item, trigger),
      },
    ];
  }

  const headerAction =
    batasHari !== null && gate === "ready" ? (
      canUpdate ? (
        <div className={styles.limitWrap}>
          <div className={styles.limitRow}>
            <span className={styles.limitLabel}>Batas hari pengingat</span>
            <input
              className={styles.limitInput}
              type="text"
              inputMode="numeric"
              value={limitInput}
              aria-label="Batas hari pengingat"
              onChange={(event) => {
                setLimitInput(event.target.value.replace(/\D/g, ""));
                setLimitError("");
              }}
            />
            <button
              type="button"
              className={styles.saveButton}
              disabled={!limitValid || !limitChanged || limitSaving}
              aria-busy={limitSaving}
              onClick={() => void saveLimit()}
            >
              {limitSaving ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
          {limitError ? (
            <p role="alert" className={styles.limitError}>
              {limitError}
            </p>
          ) : null}
        </div>
      ) : (
        <p className={styles.limitText}>
          Batas hari pengingat: {batasHari}
        </p>
      )
    ) : null;

  if (gate === "loading") {
    return (
      <div className={styles.page}>
        <PageHeader title="Pengingat Pelanggan" />
        <section className={styles.tableCard}>
          <TableSkeleton />
        </section>
      </div>
    );
  }

  if (gate === "inactive") {
    return (
      <div className={styles.page}>
        <PageHeader title="Pengingat Pelanggan" />
        <EmptyCard>
          <p>Fitur ini tidak aktif di paket saat ini.</p>
        </EmptyCard>
      </div>
    );
  }

  if (gate === "noaccess") {
    return (
      <div className={styles.page}>
        <PageHeader title="Pengingat Pelanggan" />
        <EmptyCard>
          <p>Anda tidak memiliki akses ke halaman ini.</p>
        </EmptyCard>
      </div>
    );
  }

  if (gate === "error") {
    return (
      <div className={styles.page}>
        <PageHeader title="Pengingat Pelanggan" />
        <section className={styles.tableCard}>
          <div className={styles.stateBlock} role="alert">
            <p className={styles.stateText}>
              {gateError || LIST_ERROR_FALLBACK}
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadGate()}
            >
              Coba lagi
            </button>
          </div>
        </section>
      </div>
    );
  }

  const summaryLoading = reminders.loading && rows.length === 0;

  return (
    <div className={styles.page}>
      <PageHeader title="Pengingat Pelanggan" action={headerAction} />

      <section className={styles.summaryGrid} aria-label="Ringkasan pengingat">
        <article className={styles.summaryCard}>
          <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="bell" size={17} /></span><p className={styles.summaryLabel}>Perlu Diingatkan</p></span>
          {summaryLoading ? (
            <span className={styles.skeletonValue} aria-hidden="true" />
          ) : (
            <p className={styles.summaryValue}>{perluDiingatkan}</p>
          )}
        </article>
        <article className={styles.summaryCard}>
          <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="clock" size={17} /></span><p className={styles.summaryLabel}>Menunggu Terlama</p></span>
          {summaryLoading ? (
            <span className={styles.skeletonValue} aria-hidden="true" />
          ) : (
            <p className={styles.summaryValue}>{menungguTerlama}</p>
          )}
        </article>
        <article className={styles.summaryCard}>
          <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="send" size={17} /></span><p className={styles.summaryLabel}>Terkirim Hari Ini</p></span>
          {summaryLoading ? (
            <span className={styles.skeletonValue} aria-hidden="true" />
          ) : (
            <p className={styles.summaryValue}>{terkirimHariIni}</p>
          )}
        </article>
      </section>

      <div className={styles.toolbar}>
                <SearchBar value={search} onChange={setSearch} placeholder="Pelanggan / nota" label="Cari nama pelanggan atau nomor nota" className={styles.searchField} />
        <div className={styles.filterField}>
          <Dropdown
            label="Lama Menunggu"
            value={waitFilter}
            options={WAIT_FILTER_OPTIONS}
            onSelect={setWaitFilter}
          />
        </div>
      </div>

      {toast ? (
        <p role="status" className={styles.toast}>
          {toast}
        </p>
      ) : null}

      <section className={styles.tableCard}>
        {reminders.loading && rows.length === 0 ? (
          <TableSkeleton />
        ) : reminders.error ? (
          <div className={styles.stateBlock} role="alert">
            <p className={styles.stateText}>{reminders.error}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void reloadAll()}
            >
              Coba lagi
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className={styles.emptySlot}>
            <EmptyCard>
              <p>
                {hasClientFilter
                  ? "Tidak ada hasil untuk pencarian ini."
                  : "Tidak ada pelanggan yang perlu diingatkan."}
              </p>
            </EmptyCard>
          </div>
        ) : (
          <>
          <div className={styles.tableWrap}>
            <table
              className={styles.table}
              aria-label="Daftar pengingat pelanggan"
            >
              <thead>
                <tr>
                  <th>Pelanggan / Nota</th>
                  <th>Nomor WhatsApp</th>
                  <th>Siap Diambil Sejak</th>
                  <th>Lama Menunggu</th>
                  <th className={styles.moneyHeader}>Total Tagihan</th>
                  <th>Status Bayar</th>
                  <th className={styles.actionsHeader}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {reminderPage.pageItems.map((item) => (
                  <tr key={item.idTransaksi}>
                    <td className={styles.customerCell}>
                      <span className={styles.customerName}>
                        {item.namaPelanggan}
                      </span>
                      <span className={styles.noteNumber}>
                        {item.nomorNota}
                      </span>
                    </td>
                    <td className={styles.cell} data-label="WhatsApp">
                      {formatPhoneDisplay(item.nomorTelepon)}
                    </td>
                    <td
                      className={`${styles.cell} ${styles.dateTimeCell}`}
                      data-label="Siap sejak"
                    >
                      <span className={styles.dateValue}>
                        {formatTableDate(
                          item.siapDiambilPada ?? item.waktuSiapDiambil,
                        )}
                      </span>{" "}
                      <span className={styles.timeValue}>
                        {formatTableTime(
                          item.siapDiambilPada ?? item.waktuSiapDiambil,
                        )}
                      </span>
                    </td>
                    <td className={styles.cell} data-label="Menunggu">
                      <span
                        className={`badge ${
                          waitingPillTone(item.hariMenunggu) === "red"
                            ? "badge-red"
                            : "badge-amber"
                        }`}
                      >
                        {item.hariMenunggu} hari
                      </span>
                    </td>
                    <td
                      className={`${styles.cell} ${styles.moneyCell}`}
                      data-label="Tagihan"
                    >
                      {formatRupiahTight(
                        item.totalTagihan ?? item.totalHarga ?? 0,
                      )}
                    </td>
                    <td className={styles.cell} data-label="Bayar">
                      <span
                        className={`badge ${paymentStatusTone(
                          item.statusPembayaran,
                        )}`}
                      >
                        {paymentStatusLabel(item.statusPembayaran)}
                      </span>
                    </td>
                    <td className={styles.actionCell}>
                      <RowActionsMenu
                        actions={rowActions(item)}
                        label={`Aksi untuk ${item.nomorNota}`}
                        nomorNota={item.nomorNota}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
              <Pagination page={reminderPage.page} totalPages={reminderPage.totalPages} total={reminderPage.total} start={reminderPage.start} end={reminderPage.end} onPageChange={reminderPage.setPage} />
          </>
        )}
      </section>

      <section className={styles.historyCard}>
        <div className={styles.historyHead}>
          <h2 className={styles.historyTitle}>Riwayat Pengingat</h2>
        </div>
        {history.loading && history.items.length === 0 ? (
          <TableSkeleton />
        ) : history.error ? (
          <div className={styles.stateBlock} role="alert">
            <p className={styles.stateText}>{history.error}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadHistory()}
            >
              Coba lagi
            </button>
          </div>
        ) : history.items.length === 0 ? (
          <div className={styles.emptySlot}>
            <EmptyCard>
              <p>Belum ada riwayat pengingat.</p>
            </EmptyCard>
          </div>
        ) : (
          <>
          <div className={styles.tableWrap}>
            <table
              className={`${styles.table} ${styles.historyTable}`}
              aria-label="Riwayat pengingat"
            >
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Pelanggan / Nota</th>
                  <th>Nomor Tujuan</th>
                  <th>Status</th>
                  <th>Disiapkan Oleh</th>
                </tr>
              </thead>
              <tbody>
                {messagePage.pageItems.map((message) => (
                  <tr key={message.idPesan}>
                    <td
                      className={`${styles.historyTimeCell} ${styles.dateTimeCell}`}
                      data-label="Waktu"
                    >
                      <span className={styles.dateValue}>
                        {formatTableDate(
                          message.terkirimPada ??
                            message.waktuKirim ??
                            message.dibuatPada,
                        )}
                      </span>{" "}
                      <span className={styles.timeValue}>
                        {formatTableTime(
                          message.terkirimPada ??
                            message.waktuKirim ??
                            message.dibuatPada,
                        )}
                      </span>
                    </td>
                    <td className={styles.customerCell}>
                      <span className={styles.customerName}>
                        {message.namaPelanggan || "-"}
                      </span>
                      <span className={styles.noteNumber}>
                        {message.nomorNota || "-"}
                      </span>
                    </td>
                    <td className={styles.cell} data-label="Tujuan">
                      {formatPhoneDisplay(
                        message.nomorTujuan || message.nomorTelepon,
                      )}
                    </td>
                    <td className={styles.cell} data-label="Status">
                      <span
                        className={`badge ${
                          message.status === "TERKIRIM"
                            ? "badge-green"
                            : "badge-gray"
                        }`}
                      >
                        {message.status === "TERKIRIM" ? "Terkirim" : "Draf"}
                      </span>
                    </td>
                    <td className={styles.cell} data-label="Oleh">
                      {message.namaPegawai || "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
              <Pagination page={messagePage.page} totalPages={messagePage.totalPages} total={messagePage.total} start={messagePage.start} end={messagePage.end} onPageChange={messagePage.setPage} />
          </>
        )}
      </section>

      {dialogItem ? (
        <WhatsAppDialog
          item={dialogItem}
          onClose={closeDialog}
          onPrepared={() => {
            setToast("Pengingat berhasil disiapkan.");
            void reloadAll();
          }}
          onSessionExpired={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
