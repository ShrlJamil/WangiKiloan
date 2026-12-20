"use client";

import { useState } from "react";
import { formatRupiah } from "../../../../lib/format";
import Dialog from "./Dialog";
import type { PickupSubmitResult, Transaction } from "./types";
import styles from "../pengambilan.module.css";

type ConfirmDialogProps = {
  transaction: Transaction;
  onClose: () => void;
  onRequestPayment: (transaction: Transaction) => void;
  onConfirm: (transaction: Transaction) => Promise<PickupSubmitResult>;
};

export default function ConfirmDialog({
  transaction,
  onClose,
  onRequestPayment,
  onConfirm,
}: ConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const unpaid = transaction.sisaTagihan > 0;

  async function handleConfirm() {
    if (unpaid) {
      onRequestPayment(transaction);
      return;
    }
    setSubmitting(true);
    setErrorMessage("");
    const result = await onConfirm(transaction);
    setSubmitting(false);
    if (!result.ok) {
      setErrorMessage(result.message ?? "Pengambilan belum bisa dicatat.");
    }
  }

  return (
    <Dialog
      title="Serahkan cucian"
      onClose={onClose}
      dismissible={!submitting}
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={submitting}
          >
            Batal
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleConfirm()}
            disabled={submitting}
          >
            {submitting ? "Memproses..." : "Serahkan"}
          </button>
        </>
      }
    >
      <p className={styles.dialogLead}>
        Serahkan cucian {transaction.nomorNota} kepada {transaction.namaPelanggan}?
      </p>
      {unpaid ? (
        <p className={styles.hintText}>
          Sisa tagihan {formatRupiah(transaction.sisaTagihan)}. Pelunasan dibuka
          sebelum cucian diserahkan.
        </p>
      ) : null}
      {errorMessage ? (
        <p className={styles.errorText} role="alert">
          {errorMessage}
        </p>
      ) : null}
    </Dialog>
  );
}
