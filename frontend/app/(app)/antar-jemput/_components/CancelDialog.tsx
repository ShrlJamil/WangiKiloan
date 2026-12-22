"use client";

import { useState } from "react";
import Dialog from "./Dialog";
import { formatRupiahTight } from "./format";
import type { Delivery } from "./types";
import styles from "../antarjemput.module.css";

type CancelDialogProps = {
  delivery: Delivery;
  onClose: () => void;
  onCancelled: () => void;
  onUnauthorized: () => void;
};

export default function CancelDialog({
  delivery,
  onClose,
  onCancelled,
  onUnauthorized,
}: CancelDialogProps) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function batalkan() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/proxy/deliveries/${delivery.idJadwal}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ statusJadwal: "DIBATALKAN" }),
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
        setError(payload.pesan || "Jadwal belum bisa dibatalkan.");
        return;
      }
      onCancelled();
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Batalkan Jadwal"
      onClose={onClose}
      dismissible={!saving}
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={saving}
          >
            Batal
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void batalkan()}
            disabled={saving}
            aria-busy={saving}
          >
            {saving ? "Memproses..." : "Batalkan Jadwal"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <p className={styles.confirmText}>
          Batalkan jadwal {delivery.nomorNota}?
        </p>
        {delivery.ongkos > 0 ? (
          <p className={styles.formHint}>
            Ongkos {formatRupiahTight(delivery.ongkos)} akan dikembalikan dari
            total transaksi.
          </p>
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
