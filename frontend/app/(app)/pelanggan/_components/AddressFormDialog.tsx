"use client";

import { useState } from "react";
import Checkbox from "../../../../components/Checkbox";
import Dialog from "./Dialog";
import WilayahPicker from "./WilayahPicker";
import type { Address } from "./types";
import styles from "../pelanggan.module.css";

type AddressFormDialogProps = {
  customerId: number;
  address: Address | null;
  hasAddresses: boolean;
  onClose: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
};

export default function AddressFormDialog({
  customerId,
  address,
  hasAddresses,
  onClose,
  onSaved,
  onUnauthorized,
}: AddressFormDialogProps) {
  const editing = address !== null;
  const [label, setLabel] = useState(address?.label ?? "Rumah");
  const [jalan, setJalan] = useState(address?.jalan ?? "");
  const [kampung, setKampung] = useState(address?.kampung ?? "");
  const [rt, setRt] = useState(address?.rt ?? "");
  const [rw, setRw] = useState(address?.rw ?? "");
  const [patokan, setPatokan] = useState(address?.patokan ?? "");
  const [kodePos, setKodePos] = useState(address?.kodePos ?? "");
  const [desaKode, setDesaKode] = useState(address?.desaKode ?? "");
  const [luarWilayah, setLuarWilayah] = useState(
    address ? address.luarWilayah || !address.desaKode : false,
  );
  const [utama, setUtama] = useState(address?.utama ?? !hasAddresses);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Alamat lama yang sudah punya desa tidak ditawari pindah ke mode bebas:
  // endpoint ubah tidak mengosongkan desa lama, jadi alamat luar provinsi
  // dibuat sebagai alamat baru supaya teksnya tidak bercampur.
  const canToggleLuar = !address || address.luarWilayah;

  async function submit() {
    if (!luarWilayah && !desaKode) {
      setError("Pilih desa/kelurahan, atau tandai alamat di luar provinsi.");
      return;
    }
    const freeText = [jalan, kampung, patokan].some((value) => value.trim() !== "");
    if (luarWilayah && !freeText) {
      setError("Isi jalan, kampung, atau patokan untuk alamat di luar provinsi.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        label: label.trim() || "Rumah",
        jalan: jalan.trim(),
        kampung: kampung.trim(),
        rt: rt.trim(),
        rw: rw.trim(),
        patokan: patokan.trim(),
        kodePos: kodePos.trim(),
        luarWilayah,
        utama,
      };
      if (!luarWilayah) body.desaKode = desaKode;
      const response = await fetch(
        editing
          ? `/api/proxy/customers/${customerId}/addresses/${address.idAlamat}`
          : `/api/proxy/customers/${customerId}/addresses`,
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
      const payload = (await response.json().catch(() => ({}))) as { pesan?: string };
      if (!response.ok) {
        setError(payload.pesan || "Alamat belum bisa disimpan.");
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
      title={editing ? "Ubah Alamat" : "Alamat Baru"}
      onClose={onClose}
      dismissible={!saving}
      wide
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
            {saving ? "Menyimpan..." : "Simpan Alamat"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Label alamat</span>
            <input
              className={styles.input}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Rumah, Kos, Kantor"
            />
          </label>
          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Alamat utama</span>
            <Checkbox
              checked={utama}
              onChange={setUtama}
              label="Jadikan alamat utama"
            />
            <span className={styles.formHint}>
              Alamat utama dipakai lebih dulu untuk jadwal antar-jemput.
            </span>
          </div>
        </div>

        {canToggleLuar ? (
          <Checkbox
            checked={luarWilayah}
            onChange={(checked) => {
              setLuarWilayah(checked);
              if (!checked) setDesaKode("");
            }}
            label="Alamat di luar provinsi terkunci"
          />
        ) : null}

        {luarWilayah ? (
          <p className={styles.formHint}>
            Alamat bebas di luar provinsi dicatat tanpa kode desa. Isi teks
            alamatnya di kolom jalan, kampung, atau patokan.
          </p>
        ) : (
          <WilayahPicker
            defaultDesaKode={address?.desaKode ?? ""}
            onChange={setDesaKode}
            onUnauthorized={onUnauthorized}
          />
        )}

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Kampung</span>
            <input
              className={styles.input}
              value={kampung}
              onChange={(event) => setKampung(event.target.value)}
              placeholder="Nama kampung"
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Jalan</span>
            <input
              className={styles.input}
              value={jalan}
              onChange={(event) => setJalan(event.target.value)}
              placeholder="Nama jalan atau nomor"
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

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Patokan</span>
            <input
              className={styles.input}
              value={patokan}
              onChange={(event) => setPatokan(event.target.value)}
              placeholder="Sebelah masjid, pagar hijau"
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Kode pos</span>
            <input
              className={styles.input}
              value={kodePos}
              onChange={(event) => setKodePos(event.target.value)}
              placeholder="46115"
              inputMode="numeric"
            />
          </label>
        </div>

        {!canToggleLuar ? (
          <p className={styles.formHint}>
            Untuk mencatat alamat di luar provinsi, tambahkan alamat baru
            dengan mode alamat bebas.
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
