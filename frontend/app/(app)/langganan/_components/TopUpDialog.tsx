"use client";

import { useMemo, useState } from "react";
import Combobox from "../../../../components/Combobox";
import Dropdown from "../../../../components/Dropdown";
import { formatDate } from "../../../../lib/format";
import Dialog from "./Dialog";
import { formatRupiahTight, metodeLabel } from "./format";
import type { SubscriptionPackage, TopUpResult } from "./types";
import styles from "../langganan.module.css";

type CustomerOption = {
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon: string;
};

type TopUpDialogProps = {
  customers: CustomerOption[];
  packages: SubscriptionPackage[];
  initialCustomerId: number | null;
  initialPackageNames: string[];
  paymentMethods: { value: string; label: string }[];
  onClose: () => void;
  onSuccess: () => void;
  onUnauthorized: () => void;
};

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

export default function TopUpDialog({
  customers,
  packages,
  initialCustomerId,
  initialPackageNames,
  paymentMethods,
  onClose,
  onSuccess,
  onUnauthorized,
}: TopUpDialogProps) {
  const paketAktif = useMemo(
    () => packages.filter((item) => item.statusAktif),
    [packages],
  );
  const paketAwal = paketAktif.find((item) =>
    initialPackageNames.includes(item.namaPaket),
  );
  const [customerId, setCustomerId] = useState(
    initialCustomerId ? String(initialCustomerId) : "",
  );
  const [packageId, setPackageId] = useState(
    paketAwal ? String(paketAwal.idPaket) : "",
  );
  const [metode, setMetode] = useState(paymentMethods[0]?.value ?? "TUNAI");
  const [jumlahBayar, setJumlahBayar] = useState(
    paketAwal ? String(paketAwal.hargaPaket) : "",
  );
  const [namaPengirim, setNamaPengirim] = useState("");
  const [bankPengirim, setBankPengirim] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<TopUpResult | null>(null);

  const paketTerpilih = paketAktif.find((item) => String(item.idPaket) === packageId);

  function pilihPaket(value: string) {
    setPackageId(value);
    const found = paketAktif.find((item) => String(item.idPaket) === value);
    if (found) setJumlahBayar(String(found.hargaPaket));
  }

  async function submit() {
    if (!customerId) {
      setError("Pilih pelanggan lebih dulu.");
      return;
    }
    if (!packageId) {
      setError("Pilih paket yang akan diisi saldonya.");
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
        customerId: Number(customerId),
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
      const payload = (await response.json().catch(() => ({}))) as
        | (Partial<TopUpResult> & { pesan?: string })
        | Record<string, never>;
      if (!response.ok) {
        setError(
          (payload as { pesan?: string }).pesan || "Top up belum bisa disimpan.",
        );
        return;
      }
      setResult(payload as TopUpResult);
      onSuccess();
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  const customerOptions = customers.map((item) => ({
    value: String(item.idPelanggan),
    label: item.namaPelanggan,
    description: item.nomorTelepon || undefined,
    searchText: `${item.namaPelanggan} ${item.nomorTelepon}`,
  }));

  const packageOptions = [
    { value: "", label: "Pilih paket" },
    ...paketAktif.map((item) => ({ value: String(item.idPaket), label: item.namaPaket })),
  ];

  const metodeOptions = paymentMethods;

  return (
    <Dialog
      title="Isi Saldo Paket"
      onClose={onClose}
      dismissible={!saving}
      footer={
        result ? (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Tutup
          </button>
        ) : (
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
              {saving ? "Memproses..." : "Simpan Isi Saldo"}
            </button>
          </>
        )
      }
    >
      {result ? (
        <div className={styles.resultBox} role="status">
          <h3 className={styles.resultTitle}>Top up berhasil</h3>
          <dl className={styles.resultGrid}>
            <div>
              <dt className={styles.resultLabel}>Paket</dt>
              <dd className={styles.resultValue}>{result.paket?.namaPaket ?? "-"}</dd>
            </div>
            <div>
              <dt className={styles.resultLabel}>Kuota ditambahkan</dt>
              <dd className={styles.resultValue}>
                {result.sisaKuotaKg.toLocaleString("id-ID", {
                  maximumFractionDigits: 1,
                })}{" "}
                kg
              </dd>
            </div>
            <div>
              <dt className={styles.resultLabel}>Saldo ditambahkan</dt>
              <dd className={styles.resultValue}>
                {formatRupiahTight(result.sisaSaldo)}
              </dd>
            </div>
            <div>
              <dt className={styles.resultLabel}>Berlaku sampai</dt>
              <dd className={styles.resultValue}>
                {formatDate(result.tanggalBerakhir)}
              </dd>
            </div>
            <div>
              <dt className={styles.resultLabel}>Metode pembayaran</dt>
              <dd className={styles.resultValue}>
                {metodeLabel(result.metodePembayaran)}
              </dd>
            </div>
            <div>
              <dt className={styles.resultLabel}>Jumlah bayar</dt>
              <dd className={styles.resultValue}>
                {formatRupiahTight(result.jumlahBayar)}
              </dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className={styles.form}>
          <div className={styles.fieldRow}>
            <div className={styles.fieldGroup}>
              <Combobox
                label="Pelanggan"
                value={customerId}
                options={customerOptions}
                onSelect={setCustomerId}
                placeholder="Ketik nama atau telepon"
                emptyText="Pelanggan tidak ditemukan"
              />
              {customers.length === 0 ? (
                <span className={styles.formHint}>
                  Belum ada pelanggan berlangganan untuk dipilih.
                </span>
              ) : null}
            </div>
            <div className={styles.fieldGroup}>
              <Dropdown
                label="Paket aktif"
                value={packageId}
                options={packageOptions}
                onSelect={pilihPaket}
              />
              {paketAktif.length === 0 ? (
                <span className={styles.formHint}>
                  Belum ada paket aktif. Tambahkan paket lebih dulu.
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
                options={metodeOptions}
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
                <span className={styles.fieldLabel}>
                  Nama Pengirim <span className={styles.requiredMark}>*</span>
                </span>
                <input
                  className={styles.input}
                  value={namaPengirim}
                  onChange={(event) => setNamaPengirim(event.target.value)}
                  placeholder="Nama pemilik rekening"
                />
              </label>
              <label className={styles.fieldGroup}>
                <span className={styles.fieldLabel}>
                  Bank Pengirim <span className={styles.requiredMark}>*</span>
                </span>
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
      )}
    </Dialog>
  );
}
