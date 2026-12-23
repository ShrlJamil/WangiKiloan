"use client";

import { useMemo, useState, type FormEvent } from "react";
import Dropdown from "../../../../components/Dropdown";
import { formatRupiah } from "../../../../lib/format";
import Dialog from "./Dialog";
import type { AppConfig, PaymentPayload, Transaction, TransactionDetail } from "./types";
import styles from "../transaksi.module.css";

type Props = {
  transaction: Transaction | TransactionDetail;
  nomorNota?: string;
  config: AppConfig | null;
  onClose: () => void;
  onSubmit: (payload: PaymentPayload) => Promise<{ ok: boolean; message?: string }>;
};

type Method = PaymentPayload["metode"];

export default function PaymentDialog({ transaction, nomorNota, config, onClose, onSubmit }: Props) {
  const sisa = transaction.sisaTagihan;
  const fitur = config?.fiturOpsional ?? {};
  const skemaProduk = config?.skemaPembayaran ?? "BAYAR_LUNAS";

  const methodOptions = useMemo(() => [
    { value: "TUNAI", label: "Tunai" },
    ...(fitur.pembayaranTransfer === true ? [{ value: "TRANSFER", label: "Transfer" }] : []),
    ...(fitur.pembayaranQris === true ? [{ value: "QRIS", label: "QRIS" }] : []),
    ...(fitur.paketLanggananDanSaldoPelanggan === true ? [{ value: "SALDO", label: "Saldo" }] : []),
  ], [fitur.pembayaranTransfer, fitur.pembayaranQris, fitur.paketLanggananDanSaldoPelanggan]);

  const [method, setMethod] = useState<Method>("TUNAI");
  const [skema, setSkema] = useState("");
  const [jumlahBayar, setJumlahBayar] = useState(String(sisa));
  const [uangDiterima, setUangDiterima] = useState(String(sisa));
  const [namaPengirim, setNamaPengirim] = useState("");
  const [bankPengirim, setBankPengirim] = useState("");
  const [saldoId, setSaldoId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const bayarNum = Number(jumlahBayar);
  const diterimaNum = Number(uangDiterima);
  const jumlahValid = Number.isFinite(bayarNum) && bayarNum > 0;

  const transferValid = namaPengirim.trim().length > 0 && bankPengirim.trim().length > 0;
  const canSubmit = !submitting && sisa > 0 && (
    method === "TUNAI"
      ? jumlahValid && Number.isFinite(diterimaNum) && diterimaNum >= bayarNum
      : method === "TRANSFER"
        ? jumlahValid && transferValid
        : method === "QRIS"
          ? jumlahValid
          : jumlahValid
  );

  const kembalian = method === "TUNAI" && Number.isFinite(diterimaNum) && Number.isFinite(bayarNum) ? diterimaNum - bayarNum : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const payload: PaymentPayload = { metode: method };
    if (skemaProduk === "DP_DAN_PELUNASAN" && skema === "BAYAR_LUNAS") payload.skema = "BAYAR_LUNAS";
    if (method !== "SALDO" || jumlahBayar.trim()) {
      if (Number.isFinite(bayarNum) && bayarNum > 0) payload.jumlahBayar = Math.round(bayarNum);
    }
    if (method === "TUNAI") payload.uangDiterima = Math.round(diterimaNum);
    if (method === "TRANSFER") {
      payload.namaPengirim = namaPengirim.trim();
      payload.bankPengirim = bankPengirim.trim();
    }
    if (method === "SALDO" && saldoId.trim()) {
      const n = Number(saldoId);
      if (Number.isFinite(n) && n > 0) payload.saldoId = Math.round(n);
    }
    setSubmitting(true);
    setError("");
    const result = await onSubmit(payload);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.message || "Pembayaran belum bisa dicatat.");
      return;
    }
  }

  return (
    <Dialog
      title={`Catat Pembayaran${nomorNota ? ` · ${nomorNota}` : ""}`}
      onClose={onClose}
      dismissible={!submitting}
      footer={<>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Batal</button>
        <button type="submit" form="payment-form" className="btn btn-primary" disabled={!canSubmit}>
          {submitting ? "Menyimpan..." : "Simpan pembayaran"}
        </button>
      </>}
    >
      <form id="payment-form" className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.summaryGrid}>
          <div className={styles.summaryItem}><span className={styles.summaryLabel}>Total harga</span><strong className={styles.summaryValue}>{formatRupiah(transaction.totalHarga)}</strong></div>
          <div className={styles.summaryItem}><span className={styles.summaryLabel}>Sudah dibayar</span><strong className={styles.summaryValue}>{formatRupiah(transaction.totalTerbayar)}</strong></div>
          <div className={styles.summaryItem}><span className={styles.summaryLabel}>Sisa tagihan</span><strong className={styles.summaryValue}>{formatRupiah(sisa)}</strong></div>
        </div>

        {skemaProduk === "DP_DAN_PELUNASAN" ? (
          <Dropdown
            label="Skema pembayaran"
            value={skema}
            options={[
              { value: "", label: "Sesuai produk (DP / pelunasan)" },
              { value: "BAYAR_LUNAS", label: "Bayar lunas sekarang" },
            ]}
            onSelect={setSkema}
          />
        ) : null}

        <Dropdown label="Metode pembayaran" value={method} options={methodOptions} onSelect={(v) => setMethod(v as Method)} />

        {method === "SALDO" ? (
          <>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Jumlah bayar (Rp, opsional)</span>
              <input className={styles.input} type="number" min={0} step={500} inputMode="numeric" value={jumlahBayar} onChange={(e) => setJumlahBayar(e.target.value)} placeholder="Kosongkan untuk potong saldo sesuai sisa" />
              <span className={styles.formHint}>Saldo rupiah dipotong sesuai nominal; paket kuota kg dipotong bila menutup sisa tagihan. Sisa setelah saldo boleh dibayar metode lain.</span>
            </label>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>ID saldo (opsional)</span>
              <input className={styles.input} type="number" min={1} inputMode="numeric" value={saldoId} onChange={(e) => setSaldoId(e.target.value)} placeholder="Kosongkan untuk saldo aktif otomatis" />
            </label>
          </>
        ) : (
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Jumlah bayar (Rp) <span className={styles.requiredMark}>*</span></span>
            <input className={styles.input} type="number" min={1} step={500} inputMode="numeric" value={jumlahBayar} onChange={(e) => setJumlahBayar(e.target.value)} />
            <span className={styles.formHint}>Isi kurang dari sisa untuk DP, atau sesuai sisa untuk pelunasan. Server yang memutuskan sah tidaknya.</span>
          </label>
        )}

        {method === "TUNAI" ? (
          <>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Uang diterima (Rp) <span className={styles.requiredMark}>*</span></span>
              <input className={styles.input} type="number" min={0} step={500} inputMode="numeric" value={uangDiterima} onChange={(e) => setUangDiterima(e.target.value)} />
            </label>
            <p className={kembalian !== null && kembalian >= 0 ? styles.hintText : styles.errorText} role="status">
              {kembalian === null
                ? "Masukkan nominal yang valid."
                : kembalian >= 0
                  ? `Perkiraan kembalian: ${formatRupiah(kembalian)}`
                  : `Uang diterima kurang ${formatRupiah(Math.abs(kembalian))}.`}
            </p>
          </>
        ) : null}

        {method === "TRANSFER" ? (
          <div className={styles.fieldRow}>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Nama pengirim <span className={styles.requiredMark}>*</span></span>
              <input className={styles.input} value={namaPengirim} onChange={(e) => setNamaPengirim(e.target.value)} placeholder="Nama pemilik rekening" />
            </label>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Bank pengirim <span className={styles.requiredMark}>*</span></span>
              <input className={styles.input} value={bankPengirim} onChange={(e) => setBankPengirim(e.target.value)} placeholder="Contoh: BCA" />
            </label>
            <p className={styles.formHint} style={{ gridColumn: "1 / -1" }}>Transfer dicatat setelah pegawai memverifikasi bukti pembayaran secara manual.</p>
          </div>
        ) : null}

        {method === "QRIS" ? (
          <p className={styles.formHint}>QRIS dicatat manual setelah pembayaran diterima; tidak ada payment gateway otomatis.</p>
        ) : null}

        {error ? <p className={styles.formError} role="alert">{error}</p> : null}
      </form>
    </Dialog>
  );
}
