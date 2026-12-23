"use client";

import { useState } from "react";
import Dialog from "./Dialog";
import { formatKuantitas } from "./format";
import type { InventoryItem, MutationKind } from "./types";
import styles from "../stok.module.css";

type StockMovementDialogProps = {
  bahan: InventoryItem;
  jenis: MutationKind;
  onClose: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
};

function parseDecimal(value: string): number {
  return Number(value.trim().replace(",", "."));
}

export default function StockMovementDialog({
  bahan,
  jenis,
  onClose,
  onSaved,
  onUnauthorized,
}: StockMovementDialogProps) {
  const [jumlah, setJumlah] = useState("");
  const [catatan, setCatatan] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const masuk = jenis === "MASUK";

  async function submit() {
    const nilai = parseDecimal(jumlah);
    if (!Number.isFinite(nilai) || nilai <= 0) {
      setError("Jumlah harus lebih dari 0.");
      return;
    }
    if (!catatan.trim()) {
      setError("Catatan wajib diisi.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/proxy/inventory/movements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bahanId: bahan.idBahan,
          jenis,
          jumlah: nilai,
          keterangan: catatan.trim(),
        }),
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setError(payload.pesan || "Mutasi stok belum bisa dicatat.");
        return;
      }
      onSaved();
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={masuk ? "Stok Masuk" : "Stok Keluar"}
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
            onClick={() => void submit()}
            disabled={saving}
            aria-busy={saving}
          >
            {saving ? "Menyimpan..." : "Simpan Mutasi"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Nama Bahan</span>
          <input className={styles.input} value={bahan.namaBahan} readOnly />
        </label>

        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>
            Jumlah <span className={styles.requiredMark}>*</span>
          </span>
          <input
            className={styles.input}
            value={jumlah}
            onChange={(event) => setJumlah(event.target.value)}
            inputMode="decimal"
            placeholder={`Jumlah dalam ${bahan.satuan}`}
            autoFocus
          />
          <span className={styles.formHint}>
            Stok tersedia: {formatKuantitas(bahan.jumlahStok, bahan.satuan)}
          </span>
        </label>

        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>
            Catatan <span className={styles.requiredMark}>*</span>
          </span>
          <textarea
            className={styles.textarea}
            value={catatan}
            onChange={(event) => setCatatan(event.target.value)}
            placeholder={masuk ? "Pembelian dari supplier" : "Pemakaian harian"}
          />
        </label>

        {error ? (
          <p className={styles.formError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
