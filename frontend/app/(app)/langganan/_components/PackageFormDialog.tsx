"use client";

import { useState } from "react";
import Dropdown from "../../../../components/Dropdown";
import { formatRupiah } from "../../../../lib/format";
import Dialog from "./Dialog";
import { formatRupiahTight, parseDecimal } from "./format";
import type { SubscriptionPackage } from "./types";
import styles from "../langganan.module.css";

type PackageFormDialogProps = {
  packageItem: SubscriptionPackage | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onUnauthorized: () => void;
};

const statusOptions = [
  { value: "AKTIF", label: "Aktif" },
  { value: "NONAKTIF", label: "Nonaktif" },
];

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

export default function PackageFormDialog({
  packageItem,
  onClose,
  onSaved,
  onUnauthorized,
}: PackageFormDialogProps) {
  const editing = packageItem !== null;
  const [namaPaket, setNamaPaket] = useState(packageItem?.namaPaket ?? "");
  const [kuota, setKuota] = useState(
    packageItem
      ? packageItem.kuotaKg.toLocaleString("id-ID", { maximumFractionDigits: 1 })
      : "",
  );
  const [harga, setHarga] = useState(
    packageItem ? String(packageItem.hargaPaket) : "",
  );
  const [masaBerlaku, setMasaBerlaku] = useState(
    packageItem ? String(packageItem.masaBerlakuHari) : "",
  );
  const [status, setStatus] = useState(
    packageItem?.statusAktif === false ? "NONAKTIF" : "AKTIF",
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const nilaiSaldo = packageItem?.nilaiSaldo ?? 0;
  const bolehKuotaNol = editing && nilaiSaldo > 0;

  async function submit() {
    const nama = namaPaket.trim();
    if (!nama) {
      setError("Nama paket wajib diisi.");
      return;
    }
    const kuotaKg = parseDecimal(kuota);
    if (!Number.isFinite(kuotaKg) || kuotaKg < 0 || (!bolehKuotaNol && kuotaKg <= 0)) {
      setError(
        bolehKuotaNol
          ? "Kuota tidak boleh negatif."
          : "Kuota dalam kilogram harus lebih dari 0.",
      );
      return;
    }
    const hargaPaket = Number(harga);
    if (!Number.isFinite(hargaPaket) || hargaPaket <= 0) {
      setError("Harga paket harus lebih dari 0.");
      return;
    }
    const masaBerlakuHari = Number(masaBerlaku);
    if (!Number.isInteger(masaBerlakuHari) || masaBerlakuHari <= 0) {
      setError("Masa berlaku harus bilangan bulat hari dan lebih dari 0.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        namaPaket: nama,
        kuotaKg,
        hargaPaket,
        masaBerlakuHari,
      };
      if (editing) body.statusAktif = status === "AKTIF";
      const response = await fetch(
        editing
          ? `/api/proxy/subscriptions/packages/${packageItem.idPaket}`
          : "/api/proxy/subscriptions/packages",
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
        idPaket?: number;
      };
      if (!response.ok) {
        setError(payload.pesan || "Paket belum bisa disimpan.");
        return;
      }
      if (!editing && status === "NONAKTIF" && payload.idPaket) {
        const patchResponse = await fetch(
          `/api/proxy/subscriptions/packages/${payload.idPaket}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ statusAktif: false }),
          },
        );
        if (patchResponse.status === 401) {
          onUnauthorized();
          return;
        }
        if (!patchResponse.ok) {
          onSaved("Paket dibuat, tetapi status nonaktif belum tersimpan.");
          return;
        }
      }
      onSaved("Paket berhasil disimpan");
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={editing ? "Sunting Paket" : "Tambah Paket"}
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
            {saving ? "Menyimpan..." : "Simpan Paket"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>
            Nama Paket <span className={styles.requiredMark}>*</span>
          </span>
          <input
            className={styles.input}
            value={namaPaket}
            onChange={(event) => setNamaPaket(event.target.value)}
            placeholder="Paket Hemat 10 kg"
            autoFocus
          />
        </label>

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Kuota dalam kilogram <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={kuota}
              onChange={(event) => setKuota(event.target.value)}
              placeholder="10"
              inputMode="decimal"
            />
            {bolehKuotaNol ? (
              <span className={styles.formHint}>
                Paket ini memberi saldo {formatRupiah(nilaiSaldo)}; kuota boleh
                0.
              </span>
            ) : null}
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Harga <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={harga ? formatRupiahTight(Number(harga)) : ""}
              onChange={(event) => setHarga(digitsOnly(event.target.value))}
              placeholder="Rp60.000"
              inputMode="numeric"
            />
          </label>
        </div>

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Masa Berlaku dalam hari{" "}
              <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={masaBerlaku}
              onChange={(event) => setMasaBerlaku(digitsOnly(event.target.value))}
              placeholder="30"
              inputMode="numeric"
            />
          </label>
          <div className={styles.fieldGroup}>
            <Dropdown
              label="Status"
              value={status}
              options={statusOptions}
              onSelect={setStatus}
            />
          </div>
        </div>

        {error ? (
          <p className={styles.formError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
