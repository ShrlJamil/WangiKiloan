"use client";

import { formatDateTime, formatRupiah, formatWeightKg } from "../../../../lib/format";
import Dialog from "./Dialog";
import type { ReceiptData } from "./types";
import styles from "../transaksi.module.css";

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
        <thead><tr><th>Layanan / Item</th><th>Qty/Berat</th><th>Subtotal</th></tr></thead>
        <tbody>
          {lines.length === 0 ? (
            <tr><td colSpan={3}>-</td></tr>
          ) : lines.map((r, i) => (
            <tr key={i}>
              <td>{r.namaLayanan}</td>
              <td>{r.beratKg != null && r.beratKg > 0 ? formatWeightKg(r.beratKg) : r.jumlah != null ? `${r.jumlah}` : "-"}</td>
              <td>{formatRupiah(r.subtotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.itemPakaian && data.itemPakaian.length > 0 ? (
        <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)" }}>
          <strong style={{ color: "var(--ink)" }}>Rincian item pakaian:</strong>{" "}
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
      <div className={styles.receiptFoot}>
        Simpan nota ini sebagai bukti transaksi.{"\n"}
        <span style={{ display: "block", marginTop: 4 }}>Terima kasih.</span>
      </div>
    </div>
  );
}

export default function ReceiptDialog({ data, onClose }: { data: ReceiptData; onClose: () => void }) {
  const copies = data.salinan && data.salinan.length > 0 ? data.salinan : ["arsip gerai", "pelanggan"];
  return (
    <Dialog title={`Nota ${data.nomorNota}`} onClose={onClose} wide
      footer={<>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Tutup</button>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>Cetak</button>
      </>}>
      <div className={`${styles.copyStack} ${styles.printArea} printArea`}>
        {copies.slice(0, data.jumlahRangkap || 2).map((label, i) => (
          <Copy key={`${label}-${i}`} data={data} label={`Salinan: ${label}`} />
        ))}
      </div>
      <p className={styles.formHint} style={{ marginTop: 12 }}>
        {data.cetakUlang ? `Ini cetak ulang (jumlah cetak tercatat: ${data.jumlahCetak}).` : "Ini cetak pertama untuk nota ini."}
      </p>
    </Dialog>
  );
}
