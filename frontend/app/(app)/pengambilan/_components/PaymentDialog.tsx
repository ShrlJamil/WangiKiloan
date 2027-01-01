"use client";

import { useEffect, useState, type FormEvent } from "react";
import Dropdown, { type DropdownOption } from "../../../../components/Dropdown";
import { formatRupiah } from "../../../../lib/format";
import Dialog from "./Dialog";
import type {
  PaymentMethod,
  PaymentPayload,
  PaymentSubmitResult,
  Transaction,
} from "./types";
import styles from "../pengambilan.module.css";
import Icon from "../../../../components/Icon";

type PaymentDialogProps = {
  transaction: Transaction;
  methodOptions: DropdownOption[];
  onClose: () => void;
  onSubmit: (
    transaction: Transaction,
    payload: PaymentPayload,
  ) => Promise<PaymentSubmitResult>;
};

export default function PaymentDialog({
  transaction,
  methodOptions,
  onClose,
  onSubmit,
}: PaymentDialogProps) {
  const [method, setMethod] = useState<PaymentMethod>("TUNAI");
  const [received, setReceived] = useState(String(transaction.sisaTagihan));
  const [senderName, setSenderName] = useState("");
  const [senderBank, setSenderBank] = useState("");
  const [proof, setProof] = useState<{ namaBerkas: string; dataUrl: string } | null>(null);
  const [proofError, setProofError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [feedback, setFeedback] = useState("");

  const sisaTagihan = transaction.sisaTagihan;
  const receivedNumber = Number(received);
  const receivedValue = Number.isFinite(receivedNumber) ? receivedNumber : 0;
  const change = receivedValue - sisaTagihan;
  const transferValid =
    senderName.trim().length > 0 && senderBank.trim().length > 0;
  const canSubmit =
    !submitting &&
    sisaTagihan > 0 &&
    (method === "TUNAI"
      ? receivedValue >= sisaTagihan
      : method === "TRANSFER"
        ? transferValid
        : true);

  useEffect(() => {
    if (!methodOptions.some((option) => option.value === method)) {
      setMethod("TUNAI");
    }
  }, [method, methodOptions]);

  useEffect(() => {
    if (method === "TUNAI") setReceived(String(transaction.sisaTagihan));
  }, [method, transaction.sisaTagihan]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const payload: PaymentPayload = {
      metode: method,
      jumlahBayar: sisaTagihan,
    };
    if (method === "TUNAI") payload.uangDiterima = receivedValue;
    if (method === "TRANSFER") {
      payload.namaPengirim = senderName.trim();
      payload.bankPengirim = senderBank.trim();
    }
    if ((method === "TRANSFER" || method === "QRIS") && proof) {
      payload.lampiranBukti = proof;
    }
    setSubmitting(true);
    setErrorMessage("");
    setFeedback("");
    const result = await onSubmit(transaction, payload);
    setSubmitting(false);
    if (!result.ok) {
      setErrorMessage(result.message ?? "Pembayaran belum bisa dicatat.");
      return;
    }
    setFeedback(result.message ?? "Pembayaran berhasil dicatat.");
  }

  return (
    <Dialog
      title="Bayar pelunasan"
      onClose={onClose}
      dismissible={!submitting}
    >
      <form className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.summaryGrid}>
          <div className={styles.summaryItem}>
            <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="receipt" size={17} /></span><span className={styles.summaryLabel}>Total harga</span></span>
            <strong className={styles.summaryValue}>
              {formatRupiah(transaction.totalHarga)}
            </strong>
          </div>
          <div className={styles.summaryItem}>
            <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="check" size={17} /></span><span className={styles.summaryLabel}>Total terbayar</span></span>
            <strong className={styles.summaryValue}>
              {formatRupiah(transaction.totalTerbayar)}
            </strong>
          </div>
          <div className={styles.summaryItem}>
            <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="wallet" size={17} /></span><span className={styles.summaryLabel}>Sisa tagihan</span></span>
            <strong className={styles.summaryValue}>
              {formatRupiah(sisaTagihan)}
            </strong>
          </div>
        </div>

        <Dropdown
          label="Metode pembayaran"
          value={method}
          options={methodOptions}
          onSelect={(value) => {
            if (methodOptions.some((option) => option.value === value)) {
              setMethod(value as PaymentMethod);
            }
          }}
        />

        {method === "TUNAI" ? (
          <>
            <div className={styles.readonlyField}>
              <span className={styles.fieldLabel}>Jumlah bayar</span>
              <strong className={styles.readonlyValue}>
                {formatRupiah(sisaTagihan)}
              </strong>
            </div>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Uang diterima</span>
              <input
                className={styles.input}
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={received}
                onChange={(event) => setReceived(event.target.value)}
              />
            </label>
            <p
              className={change >= 0 ? styles.hintText : styles.errorText}
              role="status"
            >
              {change >= 0
                ? `Kembalian ${formatRupiah(change)}`
                : `Uang diterima kurang ${formatRupiah(Math.abs(change))} dari sisa tagihan.`}
            </p>
          </>
        ) : null}

        {method === "TRANSFER" ? (
          <>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Nama pengirim</span>
              <input
                className={styles.input}
                type="text"
                value={senderName}
                onChange={(event) => setSenderName(event.target.value)}
              />
            </label>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Bank pengirim</span>
              <input
                className={styles.input}
                type="text"
                value={senderBank}
                onChange={(event) => setSenderBank(event.target.value)}
              />
            </label>
          </>
        ) : null}

        {method === "TRANSFER" || method === "QRIS" ? (
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Bukti bayar (opsional)</span>
            <input
              className={styles.input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0];
                setProof(null);
                setProofError("");
                if (!file) return;
                if (file.size > 2 * 1024 * 1024) {
                  setProofError("Bukti bayar maksimal 2 MB.");
                  return;
                }
                const reader = new FileReader();
                reader.onload = () =>
                  setProof({ namaBerkas: file.name, dataUrl: String(reader.result) });
                reader.onerror = () => setProofError("Berkas bukti bayar belum bisa dibaca.");
                reader.readAsDataURL(file);
              }}
            />
            {proof ? <span className={styles.hintText}>{proof.namaBerkas} siap dilampirkan.</span> : null}
            {proofError ? <span className={styles.errorText}>{proofError}</span> : null}
          </label>
        ) : null}

        {errorMessage ? (
          <p className={styles.errorText} role="alert">
            {errorMessage}
          </p>
        ) : null}
        {feedback ? (
          <p className={styles.successText} role="status">
            {feedback}
          </p>
        ) : null}

        <div className={styles.dialogActions}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={submitting}
          >
            Batal
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!canSubmit}
          >
            {submitting ? "Memproses..." : "Bayar"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
