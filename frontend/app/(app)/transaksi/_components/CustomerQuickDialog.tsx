"use client";

import { useState } from "react";
import Dialog from "./Dialog";
import styles from "../transaksi.module.css";

type Props = {
  initialName?: string;
  initialPhone?: string;
  onClose: () => void;
  onCreate: (body: { nama: string; nomorTelepon: string; alamat: string }) => Promise<{ ok: boolean; pesan?: string; data?: unknown }>;
  onCreated: (data: unknown, body: { nama: string; nomorTelepon: string }) => void;
};

function validPhone(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "Nomor telepon wajib diisi.";
  if (!/^[0-9+\-() ]+$/.test(trimmed)) return "Nomor telepon hanya boleh angka, spasi, +, -, atau tanda kurung.";
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return "Nomor telepon harus 8 sampai 15 angka.";
  return "";
}

export default function CustomerQuickDialog({ initialName = "", initialPhone = "", onClose, onCreate, onCreated }: Props) {
  const [nama, setNama] = useState(initialName);
  const [nomorTelepon, setNomorTelepon] = useState(initialPhone);
  const [alamat, setAlamat] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    const body = { nama: nama.trim(), nomorTelepon: nomorTelepon.trim(), alamat: alamat.trim() };
    if (!body.nama) { setError("Nama pelanggan wajib diisi."); return; }
    const phoneError = validPhone(body.nomorTelepon);
    if (phoneError) { setError(phoneError); return; }
    setSaving(true);
    setError("");
    const result = await onCreate(body);
    setSaving(false);
    if (!result.ok) { setError(result.pesan || "Pelanggan belum bisa disimpan."); return; }
    onCreated(result.data, { nama: body.nama, nomorTelepon: body.nomorTelepon });
  }

  return (
    <Dialog
      title="Pelanggan Baru"
      onClose={onClose}
      dismissible={!saving}
      footer={<>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Batal</button>
        <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={saving} aria-busy={saving}>
          {saving ? "Menyimpan..." : "Simpan"}
        </button>
      </>}
    >
      <div className={styles.form}>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Nama <span className={styles.requiredMark}>*</span></span>
          <input className={styles.input} value={nama} onChange={(e) => setNama(e.target.value)} placeholder="Nama pelanggan" autoFocus={!initialName} />
        </label>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Nomor telepon <span className={styles.requiredMark}>*</span></span>
          <input className={styles.input} value={nomorTelepon} onChange={(e) => setNomorTelepon(e.target.value)} placeholder="0812..." inputMode="tel" autoFocus={Boolean(initialName && !initialPhone)} />
        </label>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Alamat</span>
          <textarea className={styles.textarea} value={alamat} onChange={(e) => setAlamat(e.target.value)} placeholder="Alamat pelanggan" />
        </label>
        {error ? <p className={styles.formError} role="alert">{error}</p> : null}
      </div>
    </Dialog>
  );
}
