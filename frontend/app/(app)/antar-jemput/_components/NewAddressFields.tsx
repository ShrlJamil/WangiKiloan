"use client";

import { useState } from "react";
import Checkbox from "../../../../components/Checkbox";
import RegionPicker from "./RegionPicker";
import type { Address } from "./types";
import styles from "../antarjemput.module.css";

type NewAddressFieldsProps = {
  customerId: number;
  onSaved: (address: Address) => void;
  onCancel: () => void;
  onUnauthorized: () => void;
};

// Alamat pelanggan baru dari jadwal antar jemput. Endpoint alamat pelanggan
// hanya hidup saat fitur antar jemput aktif, sama seperti halaman ini.
export default function NewAddressFields({
  customerId,
  onSaved,
  onCancel,
  onUnauthorized,
}: NewAddressFieldsProps) {
  const [label, setLabel] = useState("Rumah");
  const [desaKode, setDesaKode] = useState("");
  const [alamatLengkap, setAlamatLengkap] = useState("");
  const [kodePos, setKodePos] = useState("");
  const [utama, setUtama] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!desaKode) {
      setError("Pilih desa atau kelurahan alamat.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/proxy/customers/${customerId}/addresses`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            label: label.trim() || "Rumah",
            desaKode,
            luarWilayah: false,
            kampung: "",
            rt: "",
            rw: "",
            jalan: alamatLengkap.trim(),
            patokan: "",
            kodePos: kodePos.trim(),
            utama,
          }),
        },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as
        | (Address & { pesan?: string })
        | { pesan?: string };
      if (!response.ok) {
        setError(
          (payload as { pesan?: string }).pesan || "Alamat belum bisa disimpan.",
        );
        return;
      }
      onSaved(payload as Address);
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={styles.subForm}>
      <div className={styles.subFormHead}>
        <h3 className={styles.subFormTitle}>Alamat Baru</h3>
        <Checkbox
          checked={utama}
          onChange={setUtama}
          label="Jadikan alamat utama"
        />
      </div>

      <div className={styles.fieldRow}>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Label Alamat</span>
          <input
            className={styles.input}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Rumah, Kos, Kantor"
          />
        </label>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Kode Pos</span>
          <input
            className={styles.input}
            value={kodePos}
            onChange={(event) => setKodePos(event.target.value)}
            placeholder="46115"
            inputMode="numeric"
          />
        </label>
      </div>

      <RegionPicker
        defaultDesaKode=""
        onChange={setDesaKode}
        onUnauthorized={onUnauthorized}
      />

      <label className={styles.fieldGroup}>
        <span className={styles.fieldLabel}>Alamat Lengkap</span>
        <textarea
          className={styles.textarea}
          value={alamatLengkap}
          onChange={(event) => setAlamatLengkap(event.target.value)}
          placeholder="Jalan, nomor, kampung, RT, RW, patokan"
          rows={3}
        />
      </label>

      {error ? (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.subFormActions}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onCancel}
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
          {saving ? "Menyimpan..." : "Simpan Alamat"}
        </button>
      </div>
    </div>
  );
}
