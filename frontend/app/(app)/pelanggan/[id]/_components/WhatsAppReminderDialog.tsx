"use client";

import { useMemo, useState } from "react";
import Dropdown from "../../../../../components/Dropdown";
import Dialog from "../../_components/Dialog";
import type {
  Customer,
  CustomerTransaction,
  PrepareWhatsAppResult,
} from "../../_components/types";
import styles from "../../pelanggan.module.css";

type WhatsAppReminderDialogProps = {
  customer: Customer;
  transactions: CustomerTransaction[];
  initialTransactionId: number | null;
  onClose: () => void;
  onSent: () => void;
  onUnauthorized: () => void;
};

function normalizeWhatsAppNumber(value: string): string {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  if (digits.startsWith("62")) return digits;
  return digits;
}

export default function WhatsAppReminderDialog({
  customer,
  transactions,
  initialTransactionId,
  onClose,
  onSent,
  onUnauthorized,
}: WhatsAppReminderDialogProps) {
  const daftar = useMemo(
    () => transactions.filter((item) => item.statusTransaksi !== "DIBATALKAN"),
    [transactions],
  );
  const initial =
    daftar.find((item) => item.idTransaksi === initialTransactionId) ??
    daftar[0];
  const [transaksiId, setTransaksiId] = useState(
    initial ? String(initial.idTransaksi) : "",
  );
  const [prepared, setPrepared] = useState<PrepareWhatsAppResult | null>(null);
  const [message, setMessage] = useState("");
  const [fallbackUrl, setFallbackUrl] = useState("");
  const [fallbackMessage, setFallbackMessage] = useState("");
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [marking, setMarking] = useState(false);

  function pilihTransaksi(value: string) {
    setTransaksiId(value);
    setPrepared(null);
    setMessage("");
    setFallbackUrl("");
    setFallbackMessage("");
    setError("");
  }

  async function siapkan() {
    if (!transaksiId) {
      setError("Pilih transaksi lebih dulu.");
      return;
    }
    setPreparing(true);
    setError("");
    setFallbackUrl("");
    setFallbackMessage("");
    try {
      const response = await fetch(
        "/api/proxy/notifications/whatsapp/prepare",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transaksiId: Number(transaksiId),
            sertakanTautanPelacakan: true,
          }),
        },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as Partial<
        PrepareWhatsAppResult
      > & { pesan?: string };
      if (!response.ok) {
        setError(
          (payload as { pesan?: string }).pesan ||
            "Draf pesan WhatsApp belum bisa disiapkan.",
        );
        return;
      }
      const result = payload as PrepareWhatsAppResult;
      setPrepared(result);
      setMessage(result.pesan ?? result.isi ?? "");
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setPreparing(false);
    }
  }

  async function tandaiTerkirim(isi?: string) {
    if (!prepared) return;
    setMarking(true);
    setError("");
    try {
      const response = await fetch(
        `/api/proxy/notifications/whatsapp/${prepared.idPesan}/sent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(isi ? { isi } : {}),
        },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setError(payload.pesan || "Pesan belum bisa ditandai terkirim.");
        return;
      }
      onSent();
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setMarking(false);
    }
  }

  async function bukaWhatsApp() {
    if (!prepared) return;
    if (!message.trim()) {
      setError("Pesan tidak boleh kosong.");
      return;
    }
    const phone = normalizeWhatsAppNumber(
      prepared.nomorTelepon || customer.nomorTelepon,
    );
    if (!phone) {
      setError("Nomor WhatsApp pelanggan tidak valid.");
      return;
    }
    // Dialog Kirim Pengingat di detail Pelanggan tetap menyertakan URL
    // pelacakan lengkap absolut, berbeda dari menu Pengingat Pelanggan.
    const tautanMentah = prepared.tautanPelacakan?.trim();
    const tautan = tautanMentah?.startsWith("/")
      ? `${window.location.origin}${tautanMentah}`
      : tautanMentah;
    let finalMessage = message;
    if (tautan) {
      if (tautanMentah && tautanMentah !== tautan && finalMessage.includes(tautanMentah)) {
        finalMessage = finalMessage.split(tautanMentah).join(tautan);
      } else if (!finalMessage.includes(tautan)) {
        finalMessage = `${finalMessage.trimEnd()}\nLacak status cucian Anda di ${tautan}`;
      }
    }
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(finalMessage)}`;
    // Jendela dibuka di dalam klik supaya tidak diblokir browser.
    let popup: Window | null = null;
    try {
      popup = window.open("about:blank", "_blank");
      if (popup) popup.opener = null;
    } catch {
      popup = null;
    }
    if (popup && !popup.closed) {
      try {
        popup.location.href = url;
        await tandaiTerkirim(finalMessage);
        return;
      } catch {
        popup.close();
      }
    }
    // Popup diblokir: tampilkan tautan, penandaan terkirim menunggu
    // konfirmasi pengguna setelah tautan dibuka.
    setFallbackUrl(url);
    setFallbackMessage(finalMessage);
  }

  return (
    <Dialog
      title="Draf Pesan WhatsApp"
      onClose={onClose}
      dismissible={!preparing && !marking}
      footer={
        prepared ? (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={marking}
            >
              Tutup
            </button>
            {fallbackUrl ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void tandaiTerkirim(fallbackMessage)}
                disabled={marking}
              >
                {marking ? "Menandai..." : "Tandai Terkirim"}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void bukaWhatsApp()}
              disabled={marking}
            >
              Buka WhatsApp
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Batal
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void siapkan()}
              disabled={preparing || !transaksiId}
              aria-busy={preparing}
            >
              {preparing ? "Menyiapkan..." : "Siapkan Draf"}
            </button>
          </>
        )
      }
    >
      <div className={styles.form}>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Pelanggan</span>
          <input className={styles.input} value={customer.nama} readOnly />
        </label>

        <div className={styles.fieldGroup}>
          <Dropdown
            label="Transaksi"
            value={transaksiId}
            options={[
              { value: "", label: "Pilih transaksi" },
              ...daftar.map((item) => ({
                value: String(item.idTransaksi),
                label: `${item.nomorNota} - ${item.namaLayanan ?? "Transaksi"}`,
              })),
            ]}
            onSelect={pilihTransaksi}
          />
          {daftar.length === 0 ? (
            <span className={styles.formHint}>
              Pelanggan ini belum punya transaksi untuk diingatkan.
            </span>
          ) : null}
        </div>

        {prepared ? (
          <>
            <div className={styles.fieldRow}>
              <label className={styles.fieldGroup}>
                <span className={styles.fieldLabel}>Nomor Tujuan</span>
                <input
                  className={styles.input}
                  value={prepared.nomorTelepon}
                  readOnly
                />
              </label>
              <label className={styles.fieldGroup}>
                <span className={styles.fieldLabel}>Nomor Nota</span>
                <input
                  className={styles.input}
                  value={prepared.nomorNota}
                  readOnly
                />
              </label>
            </div>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Pesan</span>
              <textarea
                className={styles.textarea}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                rows={5}
              />
            </label>
            {fallbackUrl ? (
              <p className={styles.formHint}>
                Jendela WhatsApp diblokir browser.{" "}
                <a
                  className={styles.inlineLink}
                  href={fallbackUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Buka tautan WhatsApp
                </a>{" "}
                lalu tekan Tandai Terkirim.
              </p>
            ) : null}
          </>
        ) : null}

        {error ? (
          <p className={styles.formError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
