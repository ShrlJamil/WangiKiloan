"use client";

import { useState } from "react";
import Dialog from "./Dialog";
import type { Customer } from "./types";
import styles from "../pelanggan.module.css";

type CustomerFormDialogProps = {
  customer: Customer | null;
  onClose: () => void;
  onSaved: (customer: Customer) => void;
  onUnauthorized: () => void;
};

function validatePhone(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "Nomor telepon wajib diisi.";
  if (!/^[0-9+\-() ]+$/.test(trimmed)) {
    return "Nomor telepon hanya boleh berisi angka, spasi, +, -, atau tanda kurung.";
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    return "Nomor telepon harus 8 sampai 15 angka.";
  }
  return "";
}

export default function CustomerFormDialog({
  customer,
  onClose,
  onSaved,
  onUnauthorized,
}: CustomerFormDialogProps) {
  const [nama, setNama] = useState(customer?.nama ?? "");
  const [nomorTelepon, setNomorTelepon] = useState(customer?.nomorTelepon ?? "");
  const [alamat, setAlamat] = useState(customer?.alamat ?? "");
  const [catatan, setCatatan] = useState(customer?.catatan ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const editing = customer !== null;

  async function submit() {
    const name = nama.trim();
    const phone = nomorTelepon.trim();
    if (!name) {
      setError("Nama pelanggan wajib diisi.");
      return;
    }
    const phoneError = validatePhone(phone);
    if (phoneError) {
      setError(phoneError);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        editing ? `/api/proxy/customers/${customer.idPelanggan}` : "/api/proxy/customers",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nama: name,
            nomorTelepon: phone,
            alamat: alamat.trim(),
            catatan: catatan.trim(),
          }),
        },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as Partial<Customer> & {
        pesan?: string;
      };
      if (!response.ok) {
        setError(payload.pesan || "Pelanggan belum bisa disimpan.");
        return;
      }
      onSaved(payload as Customer);
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={editing ? "Ubah Pelanggan" : "Pelanggan Baru"}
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
            {saving ? "Menyimpan..." : "Simpan"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Nama <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={nama}
              onChange={(event) => setNama(event.target.value)}
              placeholder="Nama pelanggan"
              autoFocus
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Nomor telepon <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={nomorTelepon}
              onChange={(event) => setNomorTelepon(event.target.value)}
              placeholder="0812..."
              inputMode="tel"
            />
          </label>
        </div>
        <p className={styles.formHint}>
          Kombinasi nama dan nomor telepon harus unik. Bila sudah terdaftar,
          server menolak dan pesannya tampil di sini.
        </p>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Alamat</span>
          <textarea
            className={styles.textarea}
            value={alamat}
            onChange={(event) => setAlamat(event.target.value)}
            placeholder="Alamat singkat pelanggan"
          />
          <span className={styles.formHint}>
            Alamat antar-jemput terstruktur dikelola dari detail pelanggan.
          </span>
        </label>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Catatan</span>
          <textarea
            className={styles.textarea}
            value={catatan}
            onChange={(event) => setCatatan(event.target.value)}
            placeholder="Catatan pelanggan, misalnya alergi deterjen"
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
