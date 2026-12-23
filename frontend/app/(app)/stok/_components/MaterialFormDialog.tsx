"use client";

import { useState } from "react";
import Dropdown from "../../../../components/Dropdown";
import Dialog from "./Dialog";
import type { InventoryItem } from "./types";
import styles from "../stok.module.css";

type MaterialFormDialogProps = {
  bahan: InventoryItem | null;
  satuanOptions: string[];
  onClose: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
};

function parseDecimal(value: string): number {
  return Number(value.trim().replace(",", "."));
}

export default function MaterialFormDialog({
  bahan,
  satuanOptions,
  onClose,
  onSaved,
  onUnauthorized,
}: MaterialFormDialogProps) {
  const editing = bahan !== null;
  const [namaBahan, setNamaBahan] = useState(bahan?.namaBahan ?? "");
  const [satuan, setSatuan] = useState(bahan?.satuan ?? satuanOptions[0] ?? "kg");
  const [jumlahAwal, setJumlahAwal] = useState("0");
  const [batasMinimum, setBatasMinimum] = useState(
    bahan ? String(bahan.batasMinimum) : "",
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const satuanPilihan = [
    ...new Set([...satuanOptions, ...(satuan ? [satuan] : [])]),
  ].map((item) => ({ value: item, label: item }));

  async function submit() {
    const nama = namaBahan.trim();
    if (!nama) {
      setError("Nama bahan wajib diisi.");
      return;
    }
    if (!satuan.trim()) {
      setError("Satuan wajib dipilih.");
      return;
    }
    const batas = parseDecimal(batasMinimum);
    if (!Number.isFinite(batas) || batas < 0) {
      setError("Ambang isi ulang harus angka 0 atau lebih.");
      return;
    }
    const awal = editing ? 0 : parseDecimal(jumlahAwal || "0");
    if (!editing && (!Number.isFinite(awal) || awal < 0)) {
      setError("Jumlah awal harus angka 0 atau lebih.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        namaBahan: nama,
        satuan: satuan.trim(),
        batasMinimum: batas,
      };
      if (!editing) body.jumlahStok = awal;
      const response = await fetch(
        editing ? `/api/proxy/inventory/${bahan.idBahan}` : "/api/proxy/inventory",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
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
        setError(payload.pesan || "Bahan belum bisa disimpan.");
        return;
      }
      onSaved();
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  const ambangField = (
    <label className={styles.fieldGroup}>
      <span className={styles.fieldLabel}>
        Ambang Isi Ulang <span className={styles.requiredMark}>*</span>
      </span>
      <input
        className={styles.input}
        value={batasMinimum}
        onChange={(event) => setBatasMinimum(event.target.value)}
        inputMode="decimal"
        placeholder="5"
      />
      <span className={styles.formHint}>
        Bahan ditandai perlu isi ulang saat stok mencapai ambang ini.
      </span>
    </label>
  );

  return (
    <Dialog
      title={editing ? "Sunting Bahan" : "Tambah Bahan"}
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
            {saving ? "Menyimpan..." : "Simpan Bahan"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Nama Bahan <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={namaBahan}
              onChange={(event) => setNamaBahan(event.target.value)}
              placeholder="Deterjen Cair"
              autoFocus
            />
          </label>
          <div className={styles.fieldGroup}>
            <Dropdown
              label="Satuan"
              value={satuan}
              options={satuanPilihan}
              onSelect={setSatuan}
            />
          </div>
        </div>

        {editing ? (
          ambangField
        ) : (
          <div className={styles.fieldRow}>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>
                Jumlah Awal <span className={styles.requiredMark}>*</span>
              </span>
              <input
                className={styles.input}
                value={jumlahAwal}
                onChange={(event) => setJumlahAwal(event.target.value)}
                inputMode="decimal"
                placeholder="0"
              />
              <span className={styles.formHint}>
                Stok awal tercatat sebagai mutasi masuk.
              </span>
            </label>
            {ambangField}
          </div>
        )}

        {error ? (
          <p className={styles.formError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
