"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatPhoneDisplay,
  normalizeWhatsAppNumber,
} from "./format";
import type { PrepareResponse, ReminderItem } from "./types";
import styles from "../pengingat.module.css";

type WhatsAppDialogProps = {
  item: ReminderItem;
  onClose: () => void;
  onPrepared: () => void;
  onSessionExpired: () => void;
};

function buildInitialMessage(item: ReminderItem): string {
  const tempat = item.namaCabang?.trim() || "gerai kami";
  return `Halo ${item.namaPelanggan}, laundry Anda dengan nomor nota ${item.nomorNota} sudah siap diambil di ${tempat}. Terima kasih.`;
}

export default function WhatsAppDialog({
  item,
  onClose,
  onPrepared,
  onSessionExpired,
}: WhatsAppDialogProps) {
  const titleId = useId();
  const messageId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState(() => buildInitialMessage(item));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [preparedUrl, setPreparedUrl] = useState("");

  const phoneDisplay = formatPhoneDisplay(item.nomorTelepon);
  const canSubmit = message.trim().length > 0 && !submitting;

  useEffect(() => {
    messageRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleOpenWhatsApp() {
    if (!canSubmit) return;
    setError("");
    // Buka jendela segera di dalam klik supaya tidak diblokir browser,
    // alamatnya diisi sesudah server menjawab.
    let popup: Window | null = null;
    try {
      popup = window.open("about:blank", "_blank");
      if (popup) popup.opener = null;
    } catch {
      popup = null;
    }
    setSubmitting(true);
    try {
      const response = await fetch(
        "/api/proxy/notifications/whatsapp/prepare",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transaksiId: item.idTransaksi }),
          cache: "no-store",
        },
      );
      if (response.status === 401) {
        popup?.close();
        onSessionExpired();
        return;
      }
      const data = (await response.json().catch(() => ({}))) as Partial<
        PrepareResponse
      > & { pesan?: string };
      if (!response.ok) {
        popup?.close();
        setError(data.pesan || "Pengingat belum bisa disiapkan.");
        return;
      }
      // Kotak Pesan adalah sumber kebenaran untuk isi yang dikirim ke
      // WhatsApp. API tidak menyediakan draf sebelum pengingat dicatat,
      // jadi isi awal disusun di klien dan suntingan pengguna dihormati.
      // Tautan pelacakan selalu disertakan, termasuk bila pesan
      // suntingan pengguna tidak memuatnya.
      const tautan = data.tautanPelacakan?.trim();
      const finalMessage =
        tautan && !message.includes(tautan)
          ? `${message.trimEnd()}\nLacak status cucian Anda di ${tautan}`
          : message;
      const phone = normalizeWhatsAppNumber(
        data.nomorTelepon ?? item.nomorTelepon,
      );
      if (!phone) {
        popup?.close();
        setError("Nomor WhatsApp pelanggan tidak valid.");
        return;
      }
      const url = `https://wa.me/${phone}?text=${encodeURIComponent(finalMessage)}`;
      let opened = false;
      if (popup && !popup.closed) {
        try {
          popup.location.href = url;
          opened = true;
        } catch {
          popup.close();
        }
      }
      if (!opened) setPreparedUrl(url);
      if (data.idPesan) {
        // Tandai terkirim beserta isi suntingan supaya catatan backend
        // sama dengan pesan yang dibuka di WhatsApp.
        await fetch(
          `/api/proxy/notifications/whatsapp/${data.idPesan}/sent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isi: finalMessage }),
            cache: "no-store",
          },
        ).catch(() => undefined);
      }
      onPrepared();
      if (opened) onClose();
    } catch {
      popup?.close();
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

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
            Draf Pesan WhatsApp
          </h2>
          <button
            type="button"
            className={styles.closeButton}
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
          <div className={styles.dialogGrid}>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Pelanggan</span>
              <input
                className={styles.input}
                type="text"
                readOnly
                value={item.namaPelanggan}
              />
            </label>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Nomor Tujuan</span>
              <input
                className={styles.input}
                type="text"
                readOnly
                value={phoneDisplay}
              />
            </label>
          </div>
          <label className={styles.fieldGroup} htmlFor={messageId}>
            <span className={styles.fieldLabel}>
              Pesan <span aria-hidden="true">*</span>
            </span>
            <textarea
              id={messageId}
              ref={messageRef}
              className={styles.textarea}
              rows={3}
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
              }}
            />
          </label>
          {error ? (
            <p role="alert" className={styles.dialogError}>
              {error}
            </p>
          ) : null}
          {preparedUrl ? (
            <p className={styles.fallbackNote}>
              Jendela WhatsApp diblokir browser.{" "}
              <a
                className={styles.fallbackLink}
                href={preparedUrl}
                target="_blank"
                rel="noreferrer"
              >
                Buka WhatsApp
              </a>
            </p>
          ) : null}
        </div>
        <footer className={styles.dialogFooter}>
          <button
            type="button"
            className={styles.btnOutline}
            onClick={onClose}
          >
            Batal
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={!canSubmit}
            aria-busy={submitting}
            onClick={() => void handleOpenWhatsApp()}
          >
            {submitting ? "Menyiapkan..." : "Buka WhatsApp"}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
