"use client";

import { useEffect, useState } from "react";
import {
  formatDate,
  formatDateTime,
  formatRupiah,
  formatWeightKg,
} from "../../../../lib/format";
import Dialog from "./Dialog";
import {
  paymentStatusBadge,
  paymentStatusLabel,
  transactionStatusBadge,
  transactionStatusLabel,
} from "./labels";
import type {
  StatusHistoryEntry,
  Transaction,
  TransactionDetail,
} from "./types";
import styles from "../pengambilan.module.css";

type DetailDialogProps = {
  transaction: Transaction;
  detail: TransactionDetail | null;
  detailLoading: boolean;
  onClose: () => void;
  fetchStatusHistory: (id: number) => Promise<StatusHistoryEntry[] | null>;
};

export default function DetailDialog({
  transaction,
  detail,
  detailLoading,
  onClose,
  fetchStatusHistory,
}: DetailDialogProps) {
  const [fallbackHistory, setFallbackHistory] = useState<StatusHistoryEntry[] | null>(
    null,
  );
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);

  const view = detail ?? transaction;
  const services = detail?.detail ?? [];
  const totalKg = services.reduce((total, item) => total + (item.jumlahKg ?? 0), 0);
  const detailHistory = detail?.riwayatStatus ?? [];
  const needsHistoryFallback = !detailLoading && detailHistory.length === 0;
  const history = detailHistory.length > 0 ? detailHistory : (fallbackHistory ?? []);
  const detailFailed = !detailLoading && detail === null;

  useEffect(() => {
    if (!needsHistoryFallback) return;
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryFailed(false);
    void fetchStatusHistory(transaction.idTransaksi).then((result) => {
      if (cancelled) return;
      setHistoryLoading(false);
      if (result) setFallbackHistory(result);
      else setHistoryFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [needsHistoryFallback, fetchStatusHistory, transaction.idTransaksi]);

  return (
    <Dialog
      title="Detail transaksi"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Tutup
        </button>
      }
    >
      <div className={styles.detailStack}>
        <div>
          <p className={styles.detailCustomer}>{view.namaPelanggan}</p>
          <p className={styles.mutedText}>{view.nomorTelepon || "-"}</p>
          <p className={styles.noteNumber}>{view.nomorNota}</p>
          <p className={styles.mutedText}>
            Masuk {formatDate(view.tanggalMasuk)}
          </p>
        </div>

        <div className={styles.statusRow}>
          <span className={transactionStatusBadge(view.statusTransaksi)}>
            {transactionStatusLabel(view.statusTransaksi)}
          </span>
          <span className={paymentStatusBadge(view.statusPembayaran)}>
            {paymentStatusLabel(view.statusPembayaran)}
          </span>
        </div>

        <section>
          <h3 className={styles.sectionTitle}>Layanan</h3>
          {detailLoading ? (
            <p className={styles.mutedText}>Memuat detail...</p>
          ) : detailFailed ? (
            <p className={styles.mutedText}>Detail layanan tidak tersedia.</p>
          ) : services.length === 0 ? (
            <p className={styles.mutedText}>Belum ada rincian layanan.</p>
          ) : (
            <ul className={styles.serviceList}>
              {services.map((item) => (
                <li key={item.idDetail} className={styles.serviceItem}>
                  <span>{item.namaLayanan}</span>
                  <span className={styles.serviceAmount}>
                    {[
                      item.jumlahKg !== undefined
                        ? formatWeightKg(item.jumlahKg)
                        : "",
                      item.jumlahItem !== undefined
                        ? `${item.jumlahItem} item`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" / ") || "-"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className={styles.summaryGrid}>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Total berat</span>
            <strong className={styles.summaryValue}>
              {totalKg > 0 ? formatWeightKg(totalKg) : "-"}
            </strong>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Total harga</span>
            <strong className={styles.summaryValue}>
              {formatRupiah(view.totalHarga)}
            </strong>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Total terbayar</span>
            <strong className={styles.summaryValue}>
              {formatRupiah(view.totalTerbayar)}
            </strong>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Sisa tagihan</span>
            <strong className={styles.summaryValue}>
              {formatRupiah(view.sisaTagihan)}
            </strong>
          </div>
        </div>

        <section>
          <h3 className={styles.sectionTitle}>Riwayat status</h3>
          {history.length === 0 ? (
            <p className={styles.mutedText}>
              {detailLoading || historyLoading
                ? "Memuat riwayat..."
                : historyFailed
                  ? "Riwayat status tidak tersedia."
                  : "Belum ada riwayat status."}
            </p>
          ) : (
            <ol className={styles.historyList}>
              {history.map((entry, index) => (
                <li
                  key={`${entry.dibuatPada}-${index}`}
                  className={styles.historyItem}
                >
                  <div className={styles.historyHead}>
                    <strong>
                      {entry.statusLama
                        ? `${transactionStatusLabel(entry.statusLama)} ke ${transactionStatusLabel(entry.statusBaru)}`
                        : transactionStatusLabel(entry.statusBaru)}
                    </strong>
                    <span>{formatDateTime(entry.dibuatPada)}</span>
                  </div>
                  <p className={styles.historyMeta}>
                    {entry.pegawai || "Sistem"}
                    {entry.catatan ? `: ${entry.catatan}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Dialog>
  );
}
