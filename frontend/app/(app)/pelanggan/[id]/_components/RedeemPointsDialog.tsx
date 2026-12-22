"use client";

import { useMemo, useState } from "react";
import Dropdown from "../../../../../components/Dropdown";
import Dialog from "../../_components/Dialog";
import { formatRupiah } from "../../../../../lib/format";
import type { Customer, CustomerTransaction } from "../../_components/types";
import styles from "../../pelanggan.module.css";

type RedeemPointsDialogProps = {
  customer: Customer;
  transactions: CustomerTransaction[];
  saldoPoin: number;
  nilaiTukar: number;
  initialTransactionId: number | null;
  onClose: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
};

function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

export default function RedeemPointsDialog({
  customer,
  transactions,
  saldoPoin,
  nilaiTukar,
  initialTransactionId,
  onClose,
  onSaved,
  onUnauthorized,
}: RedeemPointsDialogProps) {
  const eligible = useMemo(
    () =>
      transactions.filter(
        (item) =>
          item.sisaTagihan > 0 && item.statusTransaksi !== "DIBATALKAN",
      ),
    [transactions],
  );
  const initial =
    eligible.find((item) => item.idTransaksi === initialTransactionId) ??
    eligible[0];
  const [transaksiId, setTransaksiId] = useState(
    initial ? String(initial.idTransaksi) : "",
  );
  const [poin, setPoin] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!transaksiId) {
      setError("Pilih transaksi yang akan memakai potongan poin.");
      return;
    }
    const jumlah = Number(poin);
    if (!Number.isInteger(jumlah) || jumlah <= 0) {
      setError("Poin harus bilangan bulat lebih dari 0.");
      return;
    }
    if (jumlah > saldoPoin) {
      setError(`Poin pelanggan hanya ${saldoPoin}.`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/proxy/loyalty/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: customer.idPelanggan,
          transactionId: Number(transaksiId),
          points: jumlah,
        }),
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setError(payload.pesan || "Poin belum bisa ditukar.");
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
      title="Tukar Poin"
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
            disabled={saving || eligible.length === 0}
            aria-busy={saving}
          >
            {saving ? "Memproses..." : "Tukar Poin"}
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
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Saldo Poin</span>
            <input
              className={styles.input}
              value={`${saldoPoin.toLocaleString("id-ID")} poin (${formatRupiahTight(nilaiTukar)})`}
              readOnly
            />
          </label>
        </div>

        <div className={styles.fieldGroup}>
          <Dropdown
            label="Transaksi"
            value={transaksiId}
            options={[
              { value: "", label: "Pilih transaksi" },
              ...eligible.map((item) => ({
                value: String(item.idTransaksi),
                label: `${item.nomorNota} - sisa ${formatRupiahTight(item.sisaTagihan)}`,
              })),
            ]}
            onSelect={setTransaksiId}
          />
          {eligible.length === 0 ? (
            <span className={styles.formHint}>
              Tidak ada transaksi belum lunas untuk penukaran poin.
            </span>
          ) : null}
        </div>

        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Poin Ditukar</span>
          <input
            className={styles.input}
            value={poin}
            onChange={(event) => setPoin(event.target.value.replace(/[^0-9]/g, ""))}
            inputMode="numeric"
            placeholder="25"
          />
          <span className={styles.formHint}>
            1 poin bernilai Rp100. Server membatasi potongan paling banyak 50%
            dari total transaksi.
          </span>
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
