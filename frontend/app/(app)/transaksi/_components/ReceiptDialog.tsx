"use client";

import { useEffect, useState } from "react";
import { formatDateTime, formatRupiah, formatWeightKg } from "../../../../lib/format";
import Dialog from "./Dialog";
import type { ReceiptData } from "./types";
import styles from "../transaksi.module.css";

type FetchResult = { ok: boolean; data?: ReceiptData; pesan?: string };

function Copy({ data, label }: { data: ReceiptData; label: string }) {
  const lines = data.rincian ?? [];
  return (
    <div className={styles.receiptSheet}>
      <div className={styles.copyLabel}>{label}</div>
      {data.cetakUlang ? <div className={styles.reprintMark}>CETAK ULANG</div> : null}
      <div className={styles.receiptHead}>
        <div className={styles.receiptBrand}>{data.namaGerai}</div>
        <div className={styles.receiptSub}>Nota Transaksi</div>
      </div>
      <div className={styles.receiptGrid}>
        <div><span className={styles.receiptLabel}>Nomor nota</span><div className={styles.receiptValue}>{data.nomorNota}</div></div>
        <div><span className={styles.receiptLabel}>Tanggal masuk</span><div className={styles.receiptValue}>{formatDateTime(data.tanggalMasuk)}</div></div>
        <div><span className={styles.receiptLabel}>Pelanggan</span><div className={styles.receiptValue}>{data.namaPelanggan}</div></div>
        <div><span className={styles.receiptLabel}>Estimasi selesai</span><div className={styles.receiptValue}>{formatDateTime(data.estimasiSelesai)}</div></div>
      </div>
      <table className={styles.receiptTable}>
        <thead><tr><th>Layanan</th><th>Jumlah/Berat</th><th>Subtotal</th></tr></thead>
        <tbody>
          {lines.length === 0 ? (
            <tr><td colSpan={3}>-</td></tr>
          ) : lines.map((r, i) => (
            <tr key={i}>
              <td>{r.namaLayanan}</td>
              <td>{r.jumlahKg != null && r.jumlahKg > 0 ? formatWeightKg(r.jumlahKg) : r.jumlahItem != null ? `${r.jumlahItem} item` : "-"}</td>
              <td>{formatRupiah(r.subtotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.itemPakaian && data.itemPakaian.length > 0 ? (
        <div className={styles.receiptItems}>
          <strong>Rincian item pakaian:</strong>{" "}
          {data.itemPakaian.map((it) => `${it.namaItem} (${it.jumlah})${it.keterangan ? ` - ${it.keterangan}` : ""}`).join(", ")}
        </div>
      ) : null}
      <div className={styles.receiptTotals}>
        <div className={styles.receiptTotalRow}><span>Subtotal</span><span>{formatRupiah(data.subtotal)}</span></div>
        {data.nilaiDiskon > 0 ? <div className={styles.receiptTotalRow}><span>Diskon</span><span>-{formatRupiah(data.nilaiDiskon)}</span></div> : null}
        {data.potonganPoin > 0 ? <div className={styles.receiptTotalRow}><span>Potongan poin</span><span>-{formatRupiah(data.potonganPoin)}</span></div> : null}
        {data.ongkosAntarJemput > 0 ? <div className={styles.receiptTotalRow}><span>Ongkos antar-jemput</span><span>{formatRupiah(data.ongkosAntarJemput)}</span></div> : null}
        <div className={`${styles.receiptTotalRow} ${styles.receiptGrand}`}><span>Total</span><span>{data.totalHargaTampil || formatRupiah(data.totalHarga)}</span></div>
        <div className={styles.receiptTotalRow}><span>Sisa tagihan</span><span>{formatRupiah(data.sisaTagihan)}</span></div>
        <div className={styles.receiptTotalRow}><span>Status pembayaran</span><span>{data.statusPembayaran}</span></div>
      </div>
      <div className={styles.receiptFoot}>Simpan nota ini sebagai bukti transaksi. Terima kasih.</div>
    </div>
  );
}

// Dialog memuat pratinjau rangkap dua tanpa mencatat cetakan. Tombol
// cetak mengambil data sekali lagi tanpa mode pratinjau, panggilan itulah
// yang menambah jumlah cetak, lalu membuka dialog cetak browser.
export default function ReceiptDialog({ onFetch, onClose, nomorNota }: { onFetch: (preview: boolean) => Promise<FetchResult>; onClose: () => void; nomorNota?: string }) {
  const [data, setData] = useState<ReceiptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void onFetch(true).then((result) => {
      if (!active) return;
      setLoading(false);
      if (!result.ok || !result.data) {
        setError(result.pesan || "Nota belum bisa dimuat.");
        return;
      }
      setData(result.data);
    });
    return () => { active = false; };
    // Pratinjau cukup dimuat sekali saat dialog dibuka.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function cetak() {
    setPrinting(true);
    setError("");
    const result = await onFetch(false);
    if (!result.ok || !result.data) {
      setPrinting(false);
      setError(result.pesan || "Nota belum bisa dimuat.");
      return;
    }
    setData(result.data);
    // Tunggu React menggambar data hasil pencatatan cetak sebelum print.
    // Jangan memakai state pemicu yang dibersihkan effect-nya sendiri,
    // timer-nya bisa batal sebelum window.print sempat berjalan.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
        setPrinting(false);
      });
    });
  }

  const copies = data ? (data.salinan && data.salinan.length > 0 ? data.salinan : ["arsip gerai", "pelanggan"]).slice(0, data.jumlahRangkap || 2) : [];

  return (
    <Dialog
      title={data ? `Nota ${data.nomorNota}` : nomorNota ? `Cetak Nota ${nomorNota}` : "Cetak Nota"}
      onClose={onClose}
      dismissible={!loading && !printing}
      wide
      footer={<>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading || printing}>Tutup</button>
        <button type="button" className="btn btn-primary" onClick={() => void cetak()} disabled={loading || printing || !data}>
          {loading ? "Menyiapkan..." : printing ? "Membuka cetak..." : data && data.jumlahCetak > 0 ? "Cetak Ulang" : "Cetak Sekarang"}
        </button>
      </>}
    >
      {error ? <p className={styles.formError} role="alert">{error}</p> : null}
      {!data ? (
        <div className={styles.receiptIntro}>
          {loading ? <p className={styles.formHint}>Menyiapkan nota...</p> : null}
        </div>
      ) : (
        <>
          <div className="print-area">
            <div className={styles.copyStack}>
              {copies.map((label, i) => <Copy key={`${label}-${i}`} data={data} label={`Salinan: ${label}`} />)}
            </div>
          </div>
          <p className={`${styles.formHint} no-print`} style={{ marginTop: 12 }}>
            {data.jumlahCetak > 0
              ? `Jumlah cetak tercatat: ${data.jumlahCetak}.`
              : "Nota ini belum pernah dicetak."}
          </p>
        </>
      )}
    </Dialog>
  );
}
