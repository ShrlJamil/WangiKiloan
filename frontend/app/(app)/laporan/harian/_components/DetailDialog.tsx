"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatDateTimeLong,
  formatLineQuantity,
  formatRupiahTight,
} from "./format";
import {
  paymentBadgeClass,
  paymentStatusLabel,
  transactionBadgeClass,
  transactionStatusLabel,
} from "./labels";
import type { TransactionDetail } from "./types";
import styles from "../laporan-harian.module.css";

type DetailDialogProps = {
  transactionId: number;
  onClose: () => void;
  onUnauthorized: () => void;
};

const DETAIL_ERROR_FALLBACK = "Detail transaksi belum bisa dimuat. Coba lagi.";

export default function DetailDialog({
  transactionId,
  onClose,
  onUnauthorized,
}: DetailDialogProps) {
  const [detail, setDetail] = useState<TransactionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setDetail(null);
    (async () => {
      try {
        const response = await fetch(`/api/proxy/transactions/${transactionId}`, {
          cache: "no-store",
        });
        if (response.status === 401) {
          onUnauthorized();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as
          | TransactionDetail
          | { pesan?: string };
        if (!active) return;
        if (!response.ok) {
          const pesan = (payload as { pesan?: string }).pesan;
          setError(pesan || DETAIL_ERROR_FALLBACK);
          setLoading(false);
          return;
        }
        setDetail(payload as TransactionDetail);
        setLoading(false);
      } catch {
        if (!active) return;
        setError(DETAIL_ERROR_FALLBACK);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [transactionId, attempt, onUnauthorized]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className={styles.dialogLayer}>
      <div
        className={styles.dialogBackdrop}
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className={styles.dialogHeader}>
          <h2 id={titleId} className={styles.dialogTitle}>
            Detail Transaksi
          </h2>
          <button
            type="button"
            className={styles.dialogClose}
            aria-label="Tutup"
            onClick={onClose}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <div className={styles.dialogBody}>
          {loading ? (
            <div className={styles.skeletonList} role="status" aria-live="polite">
              <span className={styles.srOnly}>Memuat detail transaksi...</span>
              {[0, 1, 2, 3].map((row) => (
                <span
                  key={row}
                  className={styles.skeletonRow}
                  aria-hidden="true"
                />
              ))}
            </div>
          ) : error ? (
            <div className={styles.dialogError}>
              <p role="alert" className={styles.errorText}>
                {error}
              </p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setAttempt((value) => value + 1)}
              >
                Coba lagi
              </button>
            </div>
          ) : detail ? (
            <>
              <dl className={styles.detailGrid}>
                <div>
                  <dt>Nomor nota</dt>
                  <dd className={styles.mono}>{detail.nomorNota}</dd>
                </div>
                <div>
                  <dt>Pelanggan</dt>
                  <dd>
                    {detail.namaPelanggan}
                    {detail.nomorTelepon ? ` (${detail.nomorTelepon})` : ""}
                  </dd>
                </div>
                <div>
                  <dt>Tanggal masuk</dt>
                  <dd>{formatDateTimeLong(detail.tanggalMasuk)}</dd>
                </div>
                <div>
                  <dt>Status transaksi</dt>
                  <dd>
                    <span className={`badge ${transactionBadgeClass(detail.statusTransaksi)}`}>
                      {transactionStatusLabel(detail.statusTransaksi)}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Status pembayaran</dt>
                  <dd>
                    <span
                      className={`badge ${paymentBadgeClass(detail.statusPembayaran)}`}
                    >
                      {paymentStatusLabel(detail.statusPembayaran)}
                    </span>
                  </dd>
                </div>
              </dl>

              <h3 className={styles.detailSectionTitle}>Layanan</h3>
              <ul className={styles.serviceList}>
                {detail.detail.map((line) => (
                  <li key={line.idDetail} className={styles.serviceRow}>
                    <span>{line.namaLayanan}</span>
                    <span className={styles.serviceAmount}>
                      {formatLineQuantity(line)}
                    </span>
                    <span className={styles.serviceSubtotal}>
                      {formatRupiahTight(line.subtotal)}
                    </span>
                  </li>
                ))}
              </ul>

              <dl className={styles.detailTotals}>
                <div>
                  <dt>Total</dt>
                  <dd>{formatRupiahTight(detail.totalHarga)}</dd>
                </div>
                <div>
                  <dt>Total terbayar</dt>
                  <dd>{formatRupiahTight(detail.totalTerbayar)}</dd>
                </div>
                <div>
                  <dt>Sisa tagihan</dt>
                  <dd>{formatRupiahTight(detail.sisaTagihan)}</dd>
                </div>
              </dl>

              {detail.riwayatStatus && detail.riwayatStatus.length > 0 ? (
                <>
                  <h3 className={styles.detailSectionTitle}>Riwayat Status</h3>
                  <ul className={styles.historyList}>
                    {detail.riwayatStatus.map((entry, index) => {
                      const from = entry.statusLama
                        ? transactionStatusLabel(entry.statusLama)
                        : "";
                      const to = transactionStatusLabel(entry.statusBaru);
                      return (
                        <li
                          key={`${entry.dibuatPada}-${index}`}
                          className={styles.historyRow}
                        >
                          <span className={styles.historyStatus}>
                            {from ? `${from} → ${to}` : to}
                          </span>
                          <span className={styles.historyMeta}>
                            {formatDateTimeLong(entry.dibuatPada)}
                            {entry.pegawai ? `, ${entry.pegawai}` : ""}
                          </span>
                          {entry.catatan ? (
                            <span className={styles.historyNote}>
                              {entry.catatan}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : null}
            </>
          ) : null}
        </div>

        <footer className={styles.dialogFooter}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Tutup
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
