"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Dropdown from "../../../../components/Dropdown";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import { formatDateTime, formatRupiah, formatWeightKg } from "../../../../lib/format";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import Stepper from "./Stepper";
import { useApi, isRecord } from "./api";
import { FILTER_OPTIONS, PAYMENT_STATUS_LABEL, STATUS_LABEL, TABS, cocokFilter, paymentBadgeClass, statusBadgeClass, susunStepper, type TabKey } from "./labels";
import { useMenuAkses } from "./useMenuAkses";
import type { RingkasanTransaksi, Transaction } from "./types";
import styles from "../transaksi.module.css";

const KOSONG: RingkasanTransaksi = {
  total: 0, diterima: 0, diproses: 0, dalamProses: 0, siapDiambil: 0, sudahDiambil: 0,
  dibatalkan: 0, belumLunas: 0, dp: 0, lunas: 0,
};

function StatCard({ value, label }: { value: number | null; label: string }) {
  return (
    <div className={styles.statCard}>
      <strong className={styles.statValue}>{value === null ? "–" : value.toLocaleString("id-ID")}</strong>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat data transaksi...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <span key={i} className={styles.skeletonRow} />)}
      </div>
    </div>
  );
}

export default function TransactionList() {
  const router = useRouter();
  const akses = useMenuAkses("transaksi");
  const { apiGet } = useApi();
  const [items, setItems] = useState<Transaction[]>([]);
  const [ringkasan, setRingkasan] = useState<RingkasanTransaksi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string>("SEMUA");
  const [tanggal, setTanggal] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError("");
    const base = new URLSearchParams();
    const q = search.trim();
    if (q) base.set("q", q);
    if (tanggal) base.set("tanggal", tanggal);
    const withStatus = (status?: string) => {
      const params = new URLSearchParams(base);
      if (status) params.set("status", status);
      const qs = params.toString();
      return `/api/proxy/transactions${qs ? `?${qs}` : ""}`;
    };
    type ListResponse = { data?: Transaction[]; ringkasan?: RingkasanTransaksi };
    let result: Awaited<ReturnType<typeof apiGet<ListResponse>>>;
    if (filter === "PROSES") {
      const [a, b] = await Promise.all([apiGet<ListResponse>(withStatus("DITERIMA")), apiGet<ListResponse>(withStatus("DIPROSES"))]);
      if (!a.ok) { result = a; }
      else if (!b.ok) { result = b; }
      else {
        const merged = [...(a.data.data ?? []), ...(b.data.data ?? [])];
        const seen = new Set<number>();
        const unik = merged.filter((t) => (seen.has(t.idTransaksi) ? false : (seen.add(t.idTransaksi), true)));
        unik.sort((x, y) => new Date(y.tanggalMasuk).getTime() - new Date(x.tanggalMasuk).getTime());
        result = { ok: true, data: { data: unik, ringkasan: a.data.ringkasan ?? b.data.ringkasan } };
      }
    } else {
      result = await apiGet<ListResponse>(withStatus(filter === "SEMUA" ? undefined : filter));
    }
    if (seqRef.current !== seq) return;
    if (!result.ok) {
      if (result.status === 401) return;
      setError(result.pesan);
      setLoading(false);
      return;
    }
    const payload = result.data;
    setItems(isRecord(payload) && Array.isArray(payload.data) ? payload.data : []);
    setRingkasan(isRecord(payload) && isRecord(payload.ringkasan) ? (payload.ringkasan as RingkasanTransaksi) : null);
    setLoading(false);
  }, [apiGet, filter, search, tanggal]);

  useEffect(() => {
    if (akses.status !== "ready") return;
    const timer = window.setTimeout(() => void load(), search.trim() ? 320 : 0);
    return () => window.clearTimeout(timer);
  }, [akses.status, load, search]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const canCreate = akses.permissions?.bisaBuat ?? false;
  const summary = ringkasan ?? KOSONG;

  const rows = useMemo(
    () => items.filter((tx) => cocokFilter(String(tx.statusTransaksi), filter)),
    [items, filter],
  );

  function rowActions(tx: Transaction): RowAction[] {
    return [{ key: "detail", label: "Lihat Detail", onSelect: () => router.push(`/transaksi/${tx.idTransaksi}`) }];
  }

  const activeTab: TabKey | null =
    filter === "SEMUA" || filter === "PROSES" || filter === "SIAP_DIAMBIL" || filter === "SUDAH_DIAMBIL"
      ? (filter as TabKey)
      : null;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Transaksi"
        action={akses.status === "ready" && canCreate ? (
          <Link href="/transaksi/baru" className="btn btn-primary">Transaksi Baru</Link>
        ) : undefined}
      />

      {akses.status === "loading" ? (
        <section className={styles.panel}><TableSkeleton /></section>
      ) : akses.status === "denied" ? (
        <EmptyCard><p>Anda tidak memiliki akses ke halaman ini.</p></EmptyCard>
      ) : akses.status === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>{akses.error || "Halaman belum bisa dimuat. Coba lagi."}</p>
            <button type="button" className="btn btn-secondary" onClick={akses.reload}>Coba lagi</button>
          </div>
        </EmptyCard>
      ) : (
        <>
          <div className={styles.searchBar}>
            <input
              ref={searchRef}
              className={styles.searchInput}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor nota atau pelanggan"
              aria-label="Cari nomor nota atau pelanggan"
            />
            <kbd className={styles.kbd}>Ctrl + K</kbd>
          </div>

          <div className={styles.statGrid}>
            <StatCard value={ringkasan ? summary.total : null} label="Total Transaksi" />
            <StatCard value={ringkasan ? summary.dalamProses : null} label="Dalam Proses" />
            <StatCard value={ringkasan ? summary.siapDiambil : null} label="Siap Diambil" />
            <StatCard value={ringkasan ? summary.sudahDiambil : null} label="Sudah Diambil" />
          </div>

          <section className={styles.panel} aria-busy={loading}>
            <div className={styles.tabBar}>
              <div className={styles.tabs} role="tablist" aria-label="Filter status transaksi">
                {TABS.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.key}
                    className={`${styles.tab}${activeTab === tab.key ? ` ${styles.tabActive}` : ""}`}
                    onClick={() => setFilter(tab.key)}
                  >
                    <span>{tab.label}</span>
                    <span className={`${styles.tabCount}${activeTab === tab.key ? ` ${styles.tabCountActive}` : ""}`}>
                      {ringkasan ? (summary[tab.countKey] as number) : "–"}
                    </span>
                  </button>
                ))}
              </div>
              <div className={styles.tabFilter}>
                <Dropdown label="Status" value={filter} options={FILTER_OPTIONS} onSelect={setFilter} />
              </div>
            </div>

            <div className={styles.listToolbar}>
              <label className={`field ${styles.dateField}`}>
                <span className={styles.fieldLabel}>Tanggal masuk</span>
                <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} aria-label="Filter tanggal masuk" />
              </label>
              {(search || filter !== "SEMUA" || tanggal) ? (
                <button type="button" className="btn btn-secondary" onClick={() => { setSearch(""); setFilter("SEMUA"); setTanggal(""); }}>Reset</button>
              ) : null}
              {loading && items.length > 0 ? <span className={styles.loadingHint} role="status">Memuat...</span> : null}
            </div>

            {loading && items.length === 0 ? (
              <TableSkeleton />
            ) : error ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{error}</p>
                <button type="button" className="btn btn-secondary" onClick={() => void load()}>Coba lagi</button>
              </div>
            ) : rows.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>{search || tanggal || filter !== "SEMUA"
                    ? "Tidak ada transaksi yang cocok dengan filter."
                    : canCreate
                      ? "Belum ada transaksi. Buat transaksi baru lewat tombol Transaksi Baru."
                      : "Belum ada transaksi."}</p>
                </EmptyCard>
              </div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Daftar transaksi">
                  <thead>
                    <tr>
                      <th>No. Nota</th>
                      <th>Pelanggan</th>
                      <th>Layanan</th>
                      <th>Berat / Item</th>
                      <th>Pembayaran</th>
                      <th>Proses</th>
                      <th>Cabang</th>
                      <th>Estimasi Selesai</th>
                      <th>Total</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((tx) => {
                      const expanded = expandedId === tx.idTransaksi;
                      const berat = tx.totalKg && tx.totalKg > 0 ? formatWeightKg(tx.totalKg) : "";
                      const item = tx.totalItem && tx.totalItem > 0 ? `${tx.totalItem} item` : "";
                      return [
                        <tr key={tx.idTransaksi}>
                          <td className={styles.nameCell}>
                            <button
                              type="button"
                              className={styles.expandButton}
                              aria-expanded={expanded}
                              aria-label={`${expanded ? "Tutup" : "Buka"} proses ${tx.nomorNota}`}
                              onClick={() => setExpandedId(expanded ? null : tx.idTransaksi)}
                            >
                              <span className={`${styles.chevron}${expanded ? ` ${styles.chevronOpen}` : ""}`} aria-hidden="true">▾</span>
                              {tx.nomorNota}
                            </button>
                          </td>
                          <td data-label="Pelanggan" className={styles.cell}>{tx.namaPelanggan}</td>
                          <td data-label="Layanan" className={styles.cell}>{tx.namaLayanan || "-"}</td>
                          <td data-label="Berat / Item" className={styles.cell}>{[berat, item].filter(Boolean).join(" · ") || "-"}</td>
                          <td data-label="Pembayaran" className={styles.cell}>
                            <span className={paymentBadgeClass(String(tx.statusPembayaran))}>
                              {PAYMENT_STATUS_LABEL[String(tx.statusPembayaran)] || tx.statusPembayaran}
                            </span>
                          </td>
                          <td data-label="Proses" className={styles.cell}>
                            <span className={statusBadgeClass(String(tx.statusTransaksi))}>
                              {STATUS_LABEL[String(tx.statusTransaksi)] || tx.statusTransaksi}
                            </span>
                            {tx.tahapProses ? <span className={styles.subCell}>Tahap: {tx.tahapProses}</span> : null}
                          </td>
                          <td data-label="Cabang" className={styles.cell}>{tx.namaCabang || "-"}</td>
                          <td data-label="Estimasi Selesai" className={styles.cell}>
                            {formatDateTime(tx.estimasiSelesai)}
                            {tx.terlambat ? <span className={styles.lateBadge}>Terlambat</span> : null}
                          </td>
                          <td data-label="Total" className={`${styles.cell} ${styles.moneyCell}`}>
                            {formatRupiah(tx.totalHarga)}
                            {tx.sisaTagihan > 0 ? <span className={styles.subCell}>Sisa {formatRupiah(tx.sisaTagihan)}</span> : null}
                          </td>
                          <td className={styles.actionCell}>
                            <RowActionsMenu actions={rowActions(tx)} label={`Aksi untuk transaksi ${tx.nomorNota}`} />
                          </td>
                        </tr>,
                        expanded ? (
                          <tr key={`${tx.idTransaksi}-proses`} className={styles.expandRow}>
                            <td colSpan={10}>
                              <Stepper steps={susunStepper(tx)} />
                            </td>
                          </tr>
                        ) : null,
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
