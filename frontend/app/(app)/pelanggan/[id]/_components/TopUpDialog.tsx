"use client";

import { useMemo, useState } from "react";
import Dropdown from "../../../../../components/Dropdown";
import Dialog from "../../_components/Dialog";
import { formatRupiah } from "../../../../../lib/format";
import type { Customer, SubscriptionPackage } from "../../_components/types";
import styles from "../../pelanggan.module.css";

type TopUpDialogProps = {
  customer: Customer;
  packages: SubscriptionPackage[];
  paymentMethods: { value: string; label: string }[];
  onClose: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
};

function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

export default function TopUpDialog({
  customer,
  packages,
  paymentMethods,
  onClose,
  onSaved,
  onUnauthorized,
}: TopUpDialogProps) {
  const paketAktif = useMemo(
    () => packages.filter((item) => item.statusAktif),
    [packages],
  );
  const [packageId, setPackageId] = useState(
    paketAktif[0] ? String(paketAktif[0].idPaket) : "",
  );
  const [metode, setMetode] = useState(paymentMethods[0]?.value ?? "TUNAI");
  const [jumlahBayar, setJumlahBayar] = useState(
    paketAktif[0] ? String(paketAktif[0].hargaPaket) : "",
  );
  const [namaPengirim, setNamaPengirim] = useState("");
  const [bankPengirim, setBankPengirim] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const paketTerpilih = paketAktif.find((item) => String(item.idPaket) === packageId);

  function pilihPaket(value: string) {
    setPackageId(value);
    const found = paketAktif.find((item) => String(item.idPaket) === value);
    if (found) setJumlahBayar(String(found.hargaPaket));
  }

  async function submit() {
    if (!packageId) {
      setError("Pilih paket lebih dulu.");
      return;
    }
    const amount = Number(jumlahBayar);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Jumlah bayar harus lebih dari 0.");
      return;
    }
    if (metode === "TRANSFER" && (!namaPengirim.trim() || !bankPengirim.trim())) {
      setError("Nama pengirim dan bank pengirim wajib diisi untuk transfer.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        customerId: customer.idPelanggan,
        packageId: Number(packageId),
        metodePembayaran: metode,
        jumlahBayar: amount,
      };
      if (metode === "TRANSFER") {
        body.namaPengirim = namaPengirim.trim();
        body.bankPengirim = bankPengirim.trim();
      }
      const response = await fetch("/api/proxy/subscriptions/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setError(payload.pesan || "Top up belum bisa disimpan.");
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
      title="Isi Saldo"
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
            disabled={saving || paketAktif.length === 0}
            aria-busy={saving}
          >
            {saving ? "Menyimpan..." : "Simpan Isi Saldo"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Pelanggan</span>
            <input className={styles.input} value={customer.nama} readOnly />
          </label>
          <div className={styles.fieldGroup}>
            <Dropdown
              label="Paket"
              value={packageId}
              options={[
                { value: "", label: "Pilih paket" },
                ...paketAktif.map((item) => ({
                  value: String(item.idPaket),
                  label: item.namaPaket,
                })),
              ]}
              onSelect={pilihPaket}
            />
            {paketAktif.length === 0 ? (
              <span className={styles.formHint}>
                Belum ada paket aktif. Tambahkan paket di halaman Paket
                Langganan.
              </span>
            ) : paketTerpilih ? (
              <span className={styles.formHint}>
                {paketTerpilih.kuotaKg.toLocaleString("id-ID", {
                  maximumFractionDigits: 1,
                })}{" "}
                kg, {formatRupiahTight(paketTerpilih.hargaPaket)}, berlaku{" "}
                {paketTerpilih.masaBerlakuHari} hari.
              </span>
            ) : null}
          </div>
        </div>

        <div className={styles.fieldRow}>
          <div className={styles.fieldGroup}>
            <Dropdown
              label="Metode Pembayaran"
              value={metode}
              options={paymentMethods}
              onSelect={setMetode}
            />
          </div>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Jumlah Bayar</span>
            <input
              className={styles.input}
              value={jumlahBayar ? formatRupiahTight(Number(jumlahBayar)) : ""}
              onChange={(event) => setJumlahBayar(digitsOnly(event.target.value))}
              placeholder="Rp0"
              inputMode="numeric"
            />
          </label>
        </div>

        {metode === "TRANSFER" ? (
          <div className={styles.fieldRow}>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Nama Pengirim</span>
              <input
                className={styles.input}
                value={namaPengirim}
                onChange={(event) => setNamaPengirim(event.target.value)}
                placeholder="Nama pemilik rekening"
              />
            </label>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Bank Pengirim</span>
              <input
                className={styles.input}
                value={bankPengirim}
                onChange={(event) => setBankPengirim(event.target.value)}
                placeholder="BCA, BRI, Mandiri"
              />
            </label>
          </div>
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

