"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Dropdown from "../../../../components/Dropdown";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import { formatDateTime, formatRupiah, formatWeightKg } from "../../../../lib/format";
import Dialog from "./Dialog";
import PaymentDialog from "./PaymentDialog";
import ReceiptDialog from "./ReceiptDialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import TransactionFormDialog from "./TransactionFormDialog";
import {
  PAYMENT_STATUS_LABEL,
  PROCESS_STEPS,
  STATUS_LABEL,
  STATUS_OPTIONS,
  STEP_LABEL,
  paymentBadgeClass,
  statusBadgeClass,
} from "./labels";
import type {
  AppConfig,
  CustomerOption,
  MenuItem,
  MenuPermissions,
  PaymentPayload,
  ReceiptData,
  ServiceOption,
  Transaction,
  TransactionDetail,
} from "./types";
import styles from "../transaksi.module.css";

const MENU_CODE = "transaksi";
const MENU_ERROR = "Halaman belum bisa dimuat. Coba lagi.";
const DATA_ERROR = "Data transaksi belum bisa dimuat. Coba lagi.";
const NO_ACCESS = "Anda tidak memiliki akses ke halaman ini.";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function pesanOf(payload: unknown, fallback: string): string {
  if (isRecord(payload) && typeof payload.pesan === "string" && payload.pesan.trim()) {
    return payload.pesan;
  }
  return fallback;
}

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat data transaksi...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={styles.skeletonRow} />
        ))}
      </div>
    </div>
  );
}

export default function TransactionClient() {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);

  const [items, setItems] = useState<Transaction[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("SEMUA");
  const [tanggal, setTanggal] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<TransactionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [showForm, setShowForm] = useState(false);

  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyAction, setBusyAction] = useState("");

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<TransactionDetail | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  const redirectingRef = useRef(false);
  const listSeqRef = useRef(0);
  const detailSeqRef = useRef(0);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  const apiGet = useCallback(
    async <T,>(path: string): Promise<{ ok: true; data: T } | { ok: false; status: number; pesan: string }> => {
      try {
        const res = await fetch(path, { cache: "no-store" });
        if (res.status === 401) {
          redirectToLogin();
          return { ok: false, status: 401, pesan: "Sesi berakhir." };
        }
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, status: res.status, pesan: pesanOf(payload, "Permintaan gagal.") };
        return { ok: true, data: payload as T };
      } catch {
        return { ok: false, status: 0, pesan: "Server belum bisa dihubungi. Coba lagi." };
      }
    },
    [redirectToLogin],
  );

  const apiSend = useCallback(
    async <T,>(path: string, method: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; status: number; pesan: string }> => {
      try {
        const res = await fetch(path, {
          method,
          cache: "no-store",
          headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        if (res.status === 401) {
          redirectToLogin();
          return { ok: false, status: 401, pesan: "Sesi berakhir." };
        }
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, status: res.status, pesan: pesanOf(payload, "Permintaan gagal.") };
        return { ok: true, data: payload as T };
      } catch {
        return { ok: false, status: 0, pesan: "Server belum bisa dihubungi. Coba lagi." };
      }
    },
    [redirectToLogin],
  );

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setStatus("loading");
      setStatusMessage("");
      setPermissions(null);
      setConfig(null);
      listSeqRef.current += 1;
      try {
        const [menuRes, configRes] = await Promise.all([
          fetch("/api/proxy/menu", { cache: "no-store", signal: controller.signal }),
          fetch("/api/proxy/config", { cache: "no-store", signal: controller.signal }),
        ]);
        if (menuRes.status === 401 || configRes.status === 401) {
          redirectToLogin();
          return;
        }
        const menuPayload = await menuRes.json().catch(() => ({}));
        const configPayload = configRes.ok ? await configRes.json().catch(() => null) : null;
        if (controller.signal.aborted) return;
        if (!menuRes.ok) {
          setStatus("error");
          setStatusMessage(pesanOf(menuPayload, MENU_ERROR));
          return;
        }
        const menuItems = isRecord(menuPayload) && Array.isArray(menuPayload.data) ? (menuPayload.data as MenuItem[]) : [];
        const item = menuItems.find((m) => m.kode === MENU_CODE);
        if (!item || !item.izin?.bisaBaca) {
          setStatus("denied");
          return;
        }
        setPermissions(item.izin);
        setConfig(configPayload as AppConfig | null);
        setStatus("ready");
      } catch {
        if (controller.signal.aborted) return;
        setStatus("error");
        setStatusMessage(MENU_ERROR);
      }
    }
    void load();
    return () => controller.abort();
  }, [redirectToLogin, reloadKey]);

  const loadList = useCallback(async () => {
    const seq = ++listSeqRef.current;
    setListLoading(true);
    setListError("");
    const params = new URLSearchParams();
    if (statusFilter !== "SEMUA") params.set("status", statusFilter);
    const q = search.trim();
    if (q) params.set("q", q);
    if (tanggal) params.set("tanggal", tanggal);
    const qs = params.toString();
    const result = await apiGet<{ data?: Transaction[] }>(`/api/proxy/transactions${qs ? `?${qs}` : ""}`);
    if (listSeqRef.current !== seq) return;
    if (!result.ok) {
      if (result.status === 401) return;
      setListError(result.pesan || DATA_ERROR);
      setListLoading(false);
      return;
    }
    const data = isRecord(result.data) && Array.isArray(result.data.data) ? result.data.data : [];
    setItems(data as Transaction[]);
    setListLoading(false);
  }, [apiGet, search, statusFilter, tanggal]);

  useEffect(() => {
    if (status !== "ready") return;
    const t = window.setTimeout(() => {
      void loadList();
    }, search.trim() ? 320 : 0);
    return () => window.clearTimeout(t);
  }, [status, loadList, search]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const loadDetail = useCallback(
    async (id: number) => {
      const seq = ++detailSeqRef.current;
      setDetailLoading(true);
      setDetailError("");
      const result = await apiGet<TransactionDetail>(`/api/proxy/transactions/${id}`);
      if (detailSeqRef.current !== seq) return;
      if (!result.ok) {
        if (result.status === 401) return;
        setDetailError(result.pesan || "Detail transaksi belum bisa dimuat.");
        setDetailLoading(false);
        return;
      }
      setDetail(result.data);
      setDetailLoading(false);
    },
    [apiGet],
  );

  const openDetail = useCallback(
    (tx: Transaction) => {
      setSelectedId(tx.idTransaksi);
      setActionError("");
      void loadDetail(tx.idTransaksi);
    },
    [loadDetail],
  );

  const refreshSelected = useCallback(async () => {
    await loadList();
    if (selectedId) await loadDetail(selectedId);
  }, [loadList, loadDetail, selectedId]);

  const ensureFormData = useCallback(async () => {
    if (customers.length === 0) {
      const res = await apiGet<{ data?: CustomerOption[] }>("/api/proxy/customers");
      if (res.ok && isRecord(res.data) && Array.isArray(res.data.data)) setCustomers(res.data.data as CustomerOption[]);
    }
    if (services.length === 0) {
      const res = await apiGet<{ data?: ServiceOption[] }>("/api/proxy/services?aktif=true");
      if (res.ok && isRecord(res.data) && Array.isArray(res.data.data)) {
        setServices((res.data.data as ServiceOption[]).filter((s) => s.statusAktif !== false));
      }
    }
  }, [apiGet, customers.length, services.length]);

  async function openForm() {
    setActionError("");
    await ensureFormData();
    setShowForm(true);
  }

  async function handleCreated(result: unknown, options: { cetakNota: boolean }) {
    setShowForm(false);
    const nota = isRecord(result) && typeof result.nomorNota === "string" ? result.nomorNota : "";
    setNotice(nota ? `Transaksi ${nota} berhasil dibuat.` : "Transaksi berhasil dibuat.");
    await loadList();
    const id = isRecord(result) && typeof result.idTransaksi === "number" ? result.idTransaksi : null;
    if (id) {
      setSelectedId(id);
      await loadDetail(id);
      if (options.cetakNota) await openReceiptFor(id);
    }
  }

  async function handleAdvanceStatus() {
    if (!detail) return;
    setBusyAction("status");
    setActionError("");
    const res = await apiSend<TransactionDetail>(`/api/proxy/transactions/${detail.idTransaksi}/status`, "PATCH", {});
    setBusyAction("");
    if (!res.ok) {
      if (res.status !== 401) setActionError(res.pesan);
      return;
    }
    setNotice("Status proses berhasil diperbarui.");
    await refreshSelected();
  }

  function openCancel(target: TransactionDetail) {
    setCancelTarget(target);
    setCancelReason("");
    setCancelError("");
  }

  async function submitCancel() {
    if (!cancelTarget) return;
    const alasan = cancelReason.trim();
    if (!alasan) {
      setCancelError("Alasan pembatalan wajib diisi.");
      return;
    }
    setCancelSubmitting(true);
    setCancelError("");
    const res = await apiSend(`/api/proxy/transactions/${cancelTarget.idTransaksi}/cancel`, "POST", { alasan });
    setCancelSubmitting(false);
    if (!res.ok) {
      if (res.status !== 401) setCancelError(res.pesan);
      return;
    }
    setNotice(`Transaksi ${cancelTarget.nomorNota} dibatalkan.`);
    setCancelTarget(null);
    await refreshSelected();
  }

  async function handlePaymentSubmit(payload: PaymentPayload): Promise<{ ok: boolean; message?: string }> {
    if (!detail) return { ok: false, message: "Transaksi tidak ditemukan." };
    const res = await apiSend<unknown>(`/api/proxy/transactions/${detail.idTransaksi}/payments`, "POST", payload);
    if (!res.ok) return { ok: false, message: res.pesan };
    const p = res.data;
    const kembalian = isRecord(p) && typeof p.kembalian === "number" ? p.kembalian : null;
    const sisa = isRecord(p) && typeof p.sisaTagihan === "number" ? p.sisaTagihan : null;
    let msg = "Pembayaran berhasil dicatat.";
    if (kembalian !== null && kembalian > 0) msg += ` Kembalian ${formatRupiah(kembalian)}.`;
    if (sisa !== null) msg += ` Sisa tagihan ${formatRupiah(sisa)}.`;
    setNotice(msg);
    setPaymentOpen(false);
    await refreshSelected();
    return { ok: true };
  }

  async function openReceiptFor(id: number) {
    setReceiptLoading(true);
    setActionError("");
    const res = await apiGet<ReceiptData>(`/api/proxy/transactions/${id}/receipt`);
    setReceiptLoading(false);
    if (!res.ok) {
      if (res.status !== 401) setActionError(res.pesan || "Nota belum bisa dimuat.");
      return;
    }
    setReceipt(res.data);
    // Endpoint nota menandai cetak ulang, jadi detail dan daftar disegarkan.
    void loadList();
    void loadDetail(id);
  }

  async function openReceipt() {
    if (detail) await openReceiptFor(detail.idTransaksi);
  }

  const canCreate = permissions?.bisaBuat ?? false;
  const canUpdate = permissions?.bisaUbah ?? false;
  const rows = items;
  const searching = search.trim().length > 0 || statusFilter !== "SEMUA" || !!tanggal;

  function rowActions(tx: Transaction): RowAction[] {
    return [{ key: "detail", label: "Lihat detail", onSelect: () => openDetail(tx) }];
  }

  const selectedSummary = detail ?? items.find((i) => i.idTransaksi === selectedId) ?? null;

  const prosesSteps = useMemo(() => {
    const detailSteps = detail?.prosesPengerjaan ?? [];
    const byName = new Map<string, { waktuMulai?: string; waktuSelesai?: string }>();
    for (const s of detailSteps) {
      const key = String(s.tahap || "").toUpperCase();
      if (key) byName.set(key, { waktuMulai: s.waktuMulai, waktuSelesai: s.waktuSelesai });
    }
    const tahap = detail?.tahapProses ? String(detail.tahapProses).toUpperCase() : "";
    const statusTx = String(detail?.statusTransaksi || "");
    const tahapIdx = PROCESS_STEPS.indexOf(tahap as (typeof PROCESS_STEPS)[number]);
    const isDoneAll = statusTx === "SIAP_DIAMBIL" || statusTx === "SUDAH_DIAMBIL";
    return PROCESS_STEPS.map((name, idx) => {
      const rec = byName.get(name);
      let state: "done" | "active" | "todo" = "todo";
      if (isDoneAll || (tahapIdx >= 0 && idx < tahapIdx) || rec?.waktuSelesai) state = "done";
      if (tahapIdx === idx && !isDoneAll) state = "active";
      if (!tahap && statusTx === "DIPROSES" && idx === 0 && !rec?.waktuSelesai) state = "active";
      if (isDoneAll) state = "done";
      return { name, label: STEP_LABEL[name] || name, ...rec, state };
    });
  }, [detail]);

  const canAdvance = !!detail && canUpdate && (detail.statusTransaksi === "DITERIMA" || detail.statusTransaksi === "DIPROSES");
  const canCancel = !!detail && canUpdate && detail.statusTransaksi === "DITERIMA";
  const canPay = !!detail && canCreate && detail.sisaTagihan > 0 && detail.statusTransaksi !== "DIBATALKAN" && detail.statusTransaksi !== "SUDAH_DIAMBIL";

  return (
    <div className={styles.page}>
      <PageHeader
        title="Transaksi"
        action={status === "ready" && canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => void openForm()}>
            Transaksi Baru
          </button>
        ) : undefined}
      />

      {status === "loading" ? (
        <section className={styles.panel}><TableSkeleton /></section>
      ) : status === "denied" ? (
        <EmptyCard><p>{NO_ACCESS}</p></EmptyCard>
      ) : status === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>{statusMessage || MENU_ERROR}</p>
            <button type="button" className="btn btn-secondary" onClick={() => setReloadKey((k) => k + 1)}>Coba lagi</button>
          </div>
        </EmptyCard>
      ) : (
        <>
          <div className={styles.toolbar}>
            <label className={`field ${styles.searchField}`}>
              <span className={styles.fieldLabel}>Cari transaksi</span>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nomor nota atau nama pelanggan" aria-label="Cari transaksi" />
            </label>
            <div className={styles.filterField}>
              <Dropdown label="Status" value={statusFilter} options={STATUS_OPTIONS} onSelect={setStatusFilter} />
            </div>
            <label className={`field ${styles.dateField}`}>
              <span className={styles.fieldLabel}>Tanggal</span>
              <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} aria-label="Filter tanggal" />
            </label>
            {(search || statusFilter !== "SEMUA" || tanggal) ? (
              <button type="button" className="btn btn-secondary" onClick={() => { setSearch(""); setStatusFilter("SEMUA"); setTanggal(""); }}>
                Reset
              </button>
            ) : null}
            {listLoading && items.length > 0 ? <span className={styles.loadingHint} role="status">Memuat...</span> : null}
          </div>

          {notice ? <p role="status" className={`badge badge-green ${styles.notice}`}>{notice}</p> : null}
          {actionError ? <p role="alert" className={styles.errorText} style={{ marginBottom: 12 }}>{actionError}</p> : null}

          <section className={styles.panel} aria-busy={listLoading}>
            {listLoading && items.length === 0 ? (
              <TableSkeleton />
            ) : listError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{listError}</p>
                <button type="button" className="btn btn-secondary" onClick={() => void loadList()}>Coba lagi</button>
              </div>
            ) : rows.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>{searching ? "Tidak ada transaksi yang cocok dengan filter." : canCreate ? "Belum ada transaksi. Buat transaksi baru lewat tombol Transaksi Baru." : "Belum ada transaksi."}</p>
                </EmptyCard>
              </div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Daftar transaksi">
                  <thead>
                    <tr>
                      <th>Nota / Pelanggan</th>
                      <th>Tanggal masuk</th>
                      <th>Status</th>
                      <th>Pembayaran</th>
                      <th>Total</th>
                      <th>Sisa tagihan</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((tx) => (
                      <tr key={tx.idTransaksi}>
                        <td className={styles.nameCell}>
                          {tx.nomorNota}
                          <span className={styles.subCell}>{tx.namaPelanggan}{tx.namaLayanan ? ` · ${tx.namaLayanan}` : ""}</span>
                        </td>
                        <td data-label="Tanggal masuk" className={`${styles.cell} ${styles.nowrap}`}>{formatDateTime(tx.tanggalMasuk)}</td>
                        <td data-label="Status" className={styles.cell}>
                          <span className={statusBadgeClass(String(tx.statusTransaksi))}>{STATUS_LABEL[String(tx.statusTransaksi)] || tx.statusTransaksi}</span>
                        </td>
                        <td data-label="Pembayaran" className={styles.cell}>
                          <span className={paymentBadgeClass(String(tx.statusPembayaran))}>{PAYMENT_STATUS_LABEL[String(tx.statusPembayaran)] || tx.statusPembayaran}</span>
                        </td>
                        <td data-label="Total" className={`${styles.cell} ${styles.moneyCell}`}>{formatRupiah(tx.totalHarga)}</td>
                        <td data-label="Sisa tagihan" className={`${styles.cell} ${styles.moneyCell}`}>{formatRupiah(tx.sisaTagihan)}</td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu actions={rowActions(tx)} label={`Aksi untuk transaksi ${tx.nomorNota}`} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {selectedId ? (
            <section className={`${styles.panel} ${styles.detailPanel}`} aria-label="Detail transaksi">
              <div className={styles.detailHead}>
                <div>
                  <h2 className={styles.detailTitle}>{selectedSummary?.nomorNota ? `Detail ${selectedSummary.nomorNota}` : "Detail transaksi"}</h2>
                  {selectedSummary ? <p className={styles.detailMeta}>{selectedSummary.namaPelanggan}{selectedSummary.nomorTelepon ? ` · ${selectedSummary.nomorTelepon}` : ""}</p> : null}
                  {selectedSummary ? (
                    <div className={styles.badgeRow}>
                      <span className={statusBadgeClass(String(selectedSummary.statusTransaksi))}>{STATUS_LABEL[String(selectedSummary.statusTransaksi)] || selectedSummary.statusTransaksi}</span>
                      <span className={paymentBadgeClass(String(selectedSummary.statusPembayaran))}>{PAYMENT_STATUS_LABEL[String(selectedSummary.statusPembayaran)] || selectedSummary.statusPembayaran}</span>
                      {selectedSummary.terlambat ? <span className="badge badge-red">Terlambat</span> : null}
                    </div>
                  ) : null}
                </div>
                <div className={styles.detailActions}>
                  {detail ? <button type="button" className="btn btn-secondary" onClick={() => void openReceipt()} disabled={receiptLoading}>{receiptLoading ? "Memuat nota..." : "Nota / Cetak"}</button> : null}
                  {canPay ? <button type="button" className="btn btn-secondary" onClick={() => setPaymentOpen(true)}>Catat pembayaran</button> : null}
                  {canCancel ? <button type="button" className="btn btn-secondary" onClick={() => detail && openCancel(detail)}>Batalkan</button> : null}
                  <button type="button" className="btn btn-secondary" onClick={() => { setSelectedId(null); setDetail(null); setDetailError(""); }}>Tutup</button>
                </div>
              </div>

              {detailLoading && !detail ? (
                <div className={styles.stateBlock}><p className={styles.stateText}>Memuat detail transaksi...</p></div>
              ) : detailError ? (
                <div className={styles.stateBlock}>
                  <p className={styles.errorText}>{detailError}</p>
                  <button type="button" className="btn btn-secondary" onClick={() => selectedId && void loadDetail(selectedId)}>Coba lagi</button>
                </div>
              ) : detail ? (
                <>
                  <div className={styles.summaryGrid}>
                    <div className={styles.summaryItem}><span className={styles.summaryLabel}>Tanggal masuk</span><strong className={styles.summaryValue}>{formatDateTime(detail.tanggalMasuk)}</strong></div>
                    <div className={styles.summaryItem}><span className={styles.summaryLabel}>Estimasi selesai</span><strong className={styles.summaryValue}>{formatDateTime(detail.estimasiSelesai)}</strong></div>
                    <div className={styles.summaryItem}><span className={styles.summaryLabel}>Total harga</span><strong className={styles.summaryValue}>{formatRupiah(detail.totalHarga)}</strong></div>
                    <div className={styles.summaryItem}><span className={styles.summaryLabel}>Total terbayar</span><strong className={styles.summaryValue}>{formatRupiah(detail.totalTerbayar)}</strong></div>
                    <div className={styles.summaryItem}><span className={styles.summaryLabel}>Sisa tagihan</span><strong className={styles.summaryValue}>{formatRupiah(detail.sisaTagihan)}</strong></div>
                  </div>

                  {detail.alasanPembatalan ? <p className={styles.errorText} style={{ marginTop: 12 }}>Alasan pembatalan: {detail.alasanPembatalan}</p> : null}

                  <div className={styles.section}>
                    <div className={styles.sectionHead}><h3 className={styles.sectionTitle}>Rincian layanan</h3></div>
                    <div className={styles.detailTableWrap}>
                      <table className={styles.detailTable}>
                        <thead><tr><th>Layanan</th><th>Qty / Berat</th><th>Tarif saat transaksi</th><th>Subtotal</th></tr></thead>
                        <tbody>
                          {(detail.detail && detail.detail.length > 0) ? detail.detail.map((line, idx) => {
                            const qtyLabel = line.beratKg ? formatWeightKg(Number(line.beratKg))
                              : line.jumlahKg ? formatWeightKg(Number(line.jumlahKg))
                              : line.jumlahItem ? `${line.jumlahItem} item`
                              : line.quantity ? `${line.quantity} item`
                              : "-";
                            return (
                              <tr key={line.idDetail ?? idx}>
                                <td data-label="Layanan">{line.namaLayanan}</td>
                                <td data-label="Qty/Berat">{qtyLabel}</td>
                                <td data-label="Tarif">{formatRupiah(line.tarifSaatTransaksi)}</td>
                                <td data-label="Subtotal">{formatRupiah(line.subtotal)}</td>
                              </tr>
                            );
                          }) : <tr><td colSpan={4}>Rincian layanan belum tersedia.</td></tr>}
                          <tr className={styles.totalRow}><td colSpan={3}>Subtotal</td><td data-label="Subtotal">{formatRupiah(detail.subtotal)}</td></tr>
                          {detail.nilaiDiskon > 0 ? <tr className={styles.totalRow}><td colSpan={3}>Diskon</td><td data-label="Diskon">-{formatRupiah(detail.nilaiDiskon)}</td></tr> : null}
                          {detail.potonganPoin > 0 ? <tr className={styles.totalRow}><td colSpan={3}>Potongan poin</td><td data-label="Potongan poin">-{formatRupiah(detail.potonganPoin)}</td></tr> : null}
                          {detail.ongkosAntarJemput > 0 ? <tr className={styles.totalRow}><td colSpan={3}>Ongkos antar-jemput</td><td data-label="Ongkos">+{formatRupiah(detail.ongkosAntarJemput)}</td></tr> : null}
                          <tr className={styles.totalRow}><td colSpan={3}>Total</td><td data-label="Total">{formatRupiah(detail.totalHarga)}</td></tr>
                        </tbody>
                      </table>
                    </div>
                    <p className={styles.formHint} style={{ marginTop: 10 }}>Total, diskon, poin, dan ongkos dihitung oleh server.</p>
                  </div>

                  <div className={styles.section}>
                    <div className={styles.sectionHead}>
                      <h3 className={styles.sectionTitle}>Tahap proses</h3>
                      <span className={styles.sectionHint}>Tahap maju berurutan. Status "Selesai" menandai cucian siap diambil.</span>
                    </div>
                    {detail.statusTransaksi === "DIBATALKAN" ? (
                      <p className={styles.hintText}>Transaksi dibatalkan, tidak ada proses lanjutan.</p>
                    ) : (
                      <>
                        <div className={styles.stepList}>
                          {prosesSteps.map((s, idx) => (
                            <div key={s.name} className={styles.stepItem}>
                              <span className={`${styles.stepDot} ${s.state === "done" ? styles.stepDotDone : s.state === "active" ? styles.stepDotActive : ""}`} aria-hidden="true">
                                {s.state === "done" ? "✓" : idx + 1}
                              </span>
                              <div className={styles.stepBody}>
                                <div className={styles.stepName}>{s.label}</div>
                                <div className={styles.stepTime}>
                                  {s.waktuMulai ? `Mulai: ${formatDateTime(s.waktuMulai)}` : "Belum mulai"}
                                  {s.waktuSelesai ? ` · Selesai: ${formatDateTime(s.waktuSelesai)}` : ""}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                        {canAdvance ? (
                          <div className={styles.stepActions}>
                            <button type="button" className="btn btn-primary" onClick={() => void handleAdvanceStatus()} disabled={busyAction === "status"}>
                              {busyAction === "status" ? "Memproses..." : "Majukan tahap berikutnya"}
                            </button>
                            <span className={styles.sectionHint}>Server memvalidasi urutan tahap.</span>
                          </div>
                        ) : null}
                        {detail.statusTransaksi === "SIAP_DIAMBIL" || detail.statusTransaksi === "SUDAH_DIAMBIL" ? (
                          <p className={styles.successText} style={{ marginTop: 10 }}>
                            Proses selesai.{detail.waktuSiapDiambil ? ` Siap diambil sejak ${formatDateTime(detail.waktuSiapDiambil)}.` : ""}
                          </p>
                        ) : null}
                      </>
                    )}
                  </div>

                  <div className={styles.section}>
                    <div className={styles.sectionHead}>
                      <h3 className={styles.sectionTitle}>Pembayaran</h3>
                      <span className={styles.sectionHint}>Skema: {config?.skemaPembayaran === "DP_DAN_PELUNASAN" ? "DP dan pelunasan" : "Bayar lunas"}</span>
                    </div>
                    {detail.pembayaran && detail.pembayaran.length > 0 ? (
                      <div className={styles.paymentList}>
                        {detail.pembayaran.map((p) => (
                          <div key={p.idPembayaran} className={styles.paymentCard}>
                            <div className={styles.paymentTop}>
                              <span className={styles.paymentAmount}>{formatRupiah(p.jumlahBayar)}</span>
                              <span className="badge badge-gray">{p.metode}</span>
                            </div>
                            <div className={styles.paymentMeta}>
                              {formatDateTime(p.tanggalBayar)}
                              {p.uangDiterima !== undefined && p.uangDiterima !== null ? ` · Diterima ${formatRupiah(p.uangDiterima)}` : ""}
                              {p.kembalian !== undefined && p.kembalian !== null ? ` · Kembalian ${formatRupiah(p.kembalian)}` : ""}
                              {p.namaPengirim ? ` · Pengirim ${p.namaPengirim}` : ""}
                              {p.bankPengirim ? ` (${p.bankPengirim})` : ""}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className={styles.hintText}>Belum ada pembayaran tercatat.</p>
                    )}
                    <p className={styles.hintText} style={{ marginTop: 10 }}>
                      Total terbayar: {formatRupiah(detail.totalTerbayar)} · Sisa tagihan: {formatRupiah(detail.sisaTagihan)}
                    </p>
                  </div>
                </>
              ) : null}
            </section>
          ) : null}
        </>
      )}

      {showForm ? (
        <TransactionFormDialog
          customers={customers}
          services={services}
          onClose={() => setShowForm(false)}
          onSaved={handleCreated}
          onUnauthorized={redirectToLogin}
        />
      ) : null}

      {paymentOpen && detail ? (
        <PaymentDialog
          transaction={detail}
          config={config}
          onClose={() => setPaymentOpen(false)}
          onSubmit={handlePaymentSubmit}
        />
      ) : null}

      {receipt ? <ReceiptDialog data={receipt} onClose={() => setReceipt(null)} /> : null}

      {cancelTarget ? (
        <Dialog
          title="Batalkan Transaksi"
          onClose={() => { if (!cancelSubmitting) setCancelTarget(null); }}
          dismissible={!cancelSubmitting}
          footer={<>
            <button type="button" className="btn btn-secondary" onClick={() => setCancelTarget(null)} disabled={cancelSubmitting}>Batal</button>
            <button type="button" className="btn btn-primary" onClick={() => void submitCancel()} disabled={cancelSubmitting}>{cancelSubmitting ? "Memproses..." : "Batalkan transaksi"}</button>
          </>}
        >
          <div className={styles.form}>
            <p className={styles.hintText}>Pembatalan hanya untuk transaksi berstatus <strong>Diterima</strong>. Voucher/poin yang terpakai akan dikembalikan oleh server.</p>
            <div className={styles.readonlyField}>
              <span className={styles.fieldLabel}>Nota</span>
              <span className={styles.readonlyValue}>{cancelTarget.nomorNota} — {cancelTarget.namaPelanggan}</span>
            </div>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Alasan pembatalan <span className={styles.requiredMark}>*</span></span>
              <textarea className={styles.textarea} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Contoh: pelanggan membatalkan" />
            </label>
            {cancelError ? <p className={styles.formError} role="alert">{cancelError}</p> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
