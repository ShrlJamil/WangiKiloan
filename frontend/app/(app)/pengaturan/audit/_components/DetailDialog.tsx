"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { formatRupiah, formatWeightKg } from "../../../../../lib/format";
import { formatWaktuAudit } from "./format";
import { aksiBadgeClass, aksiLabel, entitasTampil } from "./labels";
import type { AuditLogEntry } from "./types";
import styles from "../audit.module.css";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Nama field backend tetap ditampilkan, hanya dirapikan supaya mudah dibaca.
function humanizeKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function displayValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return "-";
  if (typeof value === "number") {
    // Hanya field yang jelas bernilai uang atau berat yang diberi satuan,
    // angka lain tetap apa adanya dalam pemisah ribuan Indonesia.
    if (
      /(harga|tarif|diskon|ongkos|saldo|komisi|tagihan)$/i.test(key) ||
      /^(total|subtotal|potonganPoin|jumlahBayar)$/i.test(key)
    ) {
      return formatRupiah(value);
    }
    if (/(kg|berat|kuota)$/i.test(key)) return formatWeightKg(value);
    return value.toLocaleString("id-ID");
  }
  if (typeof value === "string") {
    if (
      /(tanggal|waktu|pada)$/i.test(key) &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)
    ) {
      return formatWaktuAudit(value);
    }
    return value;
  }
  return String(value);
}

// Menampilkan isi sebelum/sesudah apa adanya dari respons backend.
function AuditValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return <p className={styles.compareEmpty}>Tidak ada data</p>;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <p className={styles.compareEmpty}>Daftar kosong</p>;
    }
    return (
      <div className={styles.compareList}>
        {value.map((item, index) => (
          <div key={index} className={styles.compareEntry}>
            <span className={styles.compareIndex}>#{index + 1}</span>
            <AuditValue value={item} />
          </div>
        ))}
      </div>
    );
  }

  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      return <p className={styles.compareEmpty}>Objek kosong</p>;
    }
    return (
      <dl className={styles.kvList}>
        {entries.map(([key, item]) => (
          <div key={key} className={styles.kvRow}>
            <dt>{humanizeKey(key)}</dt>
            <dd>
              {isRecord(item) || Array.isArray(item) ? (
                <pre className={styles.jsonBlock}>
                  {JSON.stringify(item, null, 2)}
                </pre>
              ) : (
                displayValue(key, item)
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  return <p className={styles.comparePrimitive}>{displayValue("", value)}</p>;
}

export default function DetailDialog({
  entry,
  onClose,
}: {
  entry: AuditLogEntry;
  onClose: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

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
            Lihat Detail
          </h2>
        </header>

        <div className={styles.dialogBody}>
          <dl className={styles.metaGrid}>
            <div className={styles.metaRow}>
              <dt>Waktu</dt>
              <dd>
                {entry.dibuatPada ? formatWaktuAudit(entry.dibuatPada) : "-"}
              </dd>
            </div>
            <div className={styles.metaRow}>
              <dt>Pegawai</dt>
              <dd>{entry.pegawai || "Tidak tercatat"}</dd>
            </div>
            <div className={styles.metaRow}>
              <dt>Aksi</dt>
              <dd>
                <span className={aksiBadgeClass(entry.aksi)}>{aksiLabel(entry.aksi)}</span>
              </dd>
            </div>
            <div className={styles.metaRow}>
              <dt>Entitas</dt>
              <dd>{entitasTampil(entry.entitas, entry.entitasId)}</dd>
            </div>
          </dl>

          <div className={styles.compareGrid}>
            <section
              className={styles.compareBox}
              aria-label="Data sebelum perubahan"
            >
              <h3 className={styles.compareTitle}>Sebelum</h3>
              <AuditValue value={entry.sebelum} />
            </section>
            <section
              className={styles.compareBox}
              aria-label="Data sesudah perubahan"
            >
              <h3 className={styles.compareTitle}>Sesudah</h3>
              <AuditValue value={entry.sesudah} />
            </section>
          </div>
        </div>

        <footer className={styles.dialogFooter}>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Tutup
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
