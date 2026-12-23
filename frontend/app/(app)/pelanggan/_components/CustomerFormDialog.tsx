"use client";

import { useState } from "react";
import Checkbox from "../../../../components/Checkbox";
import Dialog from "./Dialog";
import RegionPicker from "./RegionPicker";
import type { Customer } from "./types";
import styles from "../pelanggan.module.css";

type CustomerFormDialogProps = {
  customer: Customer | null;
  antarJemput: boolean;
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
  antarJemput,
  onClose,
  onSaved,
  onUnauthorized,
}: CustomerFormDialogProps) {
  const [nama, setNama] = useState(customer?.nama ?? "");
  const [nomorTelepon, setNomorTelepon] = useState(customer?.nomorTelepon ?? "");
  const [alamat, setAlamat] = useState(customer?.alamat ?? "");
  const detail = customer?.alamatUtamaDetail;
  const [labelAlamat, setLabelAlamat] = useState(detail?.label ?? "Rumah");
  const [alamatLengkap, setAlamatLengkap] = useState(
    [
      detail?.jalan,
      detail?.kampung ? `Kampung ${detail.kampung}` : "",
      detail?.rt || detail?.rw ? `RT ${detail?.rt || "-"} RW ${detail?.rw || "-"}` : "",
      detail?.patokan ? `Patokan ${detail.patokan}` : "",
    ]
      .filter(Boolean)
      .join(", "),
  );
  const [kodePos, setKodePos] = useState(detail?.kodePos ?? "");
  const [desaKode, setDesaKode] = useState(detail?.desaKode ?? "");
  const [luarWilayah, setLuarWilayah] = useState(
    detail ? detail.luarWilayah || !detail.desaKode : false,
  );
  const [catatan, setCatatan] = useState(customer?.catatan ?? "");
  const [step, setStep] = useState<1 | 2>(1);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const editing = customer !== null;

  function validateIdentity(): boolean {
    if (!nama.trim()) {
      setError("Nama pelanggan wajib diisi.");
      return false;
    }
    const phoneError = validatePhone(nomorTelepon.trim());
    if (phoneError) {
      setError(phoneError);
      return false;
    }
    setError("");
    return true;
  }

  async function submit(includeAddress: boolean) {
    if (!validateIdentity()) return;
    const name = nama.trim();
    const phone = nomorTelepon.trim();
    const alamatTerisi = [alamatLengkap, kodePos].some(
      (value) => value.trim() !== "",
    );
    if (includeAddress && antarJemput && alamatTerisi && !luarWilayah && !desaKode) {
      setError("Pilih desa/kelurahan, atau tandai alamat di luar provinsi.");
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
            ...(includeAddress && antarJemput
              ? {
                  alamatUtama: {
                    label: labelAlamat.trim() || "Rumah",
                    jalan: alamatLengkap.trim(),
                    kampung: "",
                    rt: "",
                    rw: "",
                    patokan: "",
                    kodePos: kodePos.trim(),
                    desaKode: luarWilayah ? "" : desaKode,
                    luarWilayah,
                    utama: true,
                  },
                }
              : includeAddress
                ? { alamat: alamat.trim() }
                : {}),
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
      wide={antarJemput}
      onClose={onClose}
      dismissible={!saving}
      footer={
        step === 1 ? (
          <>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Batal
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (validateIdentity()) setStep(2);
              }}
              disabled={saving}
            >
              Lanjut ke Alamat
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setStep(1)} disabled={saving}>
              Kembali
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void submit(true)}
              disabled={saving}
              aria-busy={saving}
            >
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          </>
        )
      }
    >
      <div className={styles.form}>
        <p className={styles.stepLabel}>{step === 1 ? "Langkah 1 dari 2, Data pelanggan" : "Langkah 2 dari 2, Alamat utama"}</p>
        {step === 1 ? (
          <>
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
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Catatan</span>
          <textarea
            className={styles.textarea}
            value={catatan}
            onChange={(event) => setCatatan(event.target.value)}
            placeholder="Catatan pelanggan, misalnya alergi deterjen"
          />
        </label>
          </>
        ) : (
          <>
        {antarJemput ? (
          <>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Label alamat utama</span>
              <input className={styles.input} value={labelAlamat} onChange={(event) => setLabelAlamat(event.target.value)} placeholder="Rumah, Kos, Kantor" />
            </label>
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
            <Checkbox
              checked={luarWilayah}
              onChange={(checked) => {
                setLuarWilayah(checked);
                if (!checked) setDesaKode("");
              }}
              label="Alamat di luar provinsi"
            />
            {luarWilayah ? null : (
              <RegionPicker
                defaultDesaKode={detail?.desaKode ?? ""}
                onChange={setDesaKode}
                onUnauthorized={onUnauthorized}
              />
            )}
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Kode pos</span>
              <input className={styles.input} value={kodePos} onChange={(event) => setKodePos(event.target.value)} placeholder="46115" inputMode="numeric" />
            </label>
          </>
        ) : (
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Alamat</span>
            <textarea
              className={styles.textarea}
              value={alamat}
              onChange={(event) => setAlamat(event.target.value)}
              placeholder="Alamat pelanggan"
            />
          </label>
        )}
          </>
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
