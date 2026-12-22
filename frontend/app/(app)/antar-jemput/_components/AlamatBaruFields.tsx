"use client";

import { useState } from "react";
import Checkbox from "../../../../components/Checkbox";
import WilayahPicker from "./WilayahPicker";
import type { Address } from "./types";
import styles from "../antarjemput.module.css";

type AlamatBaruFieldsProps = {
  customerId: number;
  onSaved: (address: Address) => void;
  onCancel: () => void;
  onUnauthorized: () => void;
};

// Alamat pelanggan baru dari jadwal antar jemput. Endpoint alamat pelanggan
// hanya hidup saat fitur antar jemput aktif, sama seperti halaman ini.
export default function AlamatBaruFields({
  customerId,
  onSaved,
  onCancel,
  onUnauthorized,
}: AlamatBaruFieldsProps) {
  const [label, setLabel] = useState("Rumah");
  const [desaKode, setDesaKode] = useState("");
  const [kampung, setKampung] = useState("");
  const [rt, setRt] = useState("");
  const [rw, setRw] = useState("");
  const [jalan, setJalan] = useState("");
  const [patokan, setPatokan] = useState("");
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
            kampung: kampung.trim(),
            rt: rt.trim(),
            rw: rw.trim(),
            jalan: jalan.trim(),
            patokan: patokan.trim(),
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

      <WilayahPicker
        defaultDesaKode=""
        onChange={setDesaKode}
        onUnauthorized={onUnauthorized}
      />

      <div className={styles.fieldRow}>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Kampung</span>
          <input
            className={styles.input}
            value={kampung}
            onChange={(event) => setKampung(event.target.value)}
          />
        </label>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Jalan / Nomor</span>
          <input
            className={styles.input}
            value={jalan}
            onChange={(event) => setJalan(event.target.value)}
            placeholder="Jalan Yudanagara Nomor 12"
          />
        </label>
      </div>

      <div className={styles.fieldRow}>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>RT</span>
          <input
            className={styles.input}
            value={rt}
            onChange={(event) => setRt(event.target.value)}
            placeholder="003"
          />
        </label>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>RW</span>
          <input
            className={styles.input}
            value={rw}
            onChange={(event) => setRw(event.target.value)}
            placeholder="005"
          />
        </label>
      </div>

      <label className={styles.fieldGroup}>
        <span className={styles.fieldLabel}>Patokan</span>
        <input
          className={styles.input}
          value={patokan}
          onChange={(event) => setPatokan(event.target.value)}
          placeholder="Sebelah masjid, pagar hijau"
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
