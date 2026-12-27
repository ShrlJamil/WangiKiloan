"use client";

import Dialog from "./Dialog";
import {
  formatRupiahTight,
  formatWaktu,
  jenisBadge,
  jenisLabel,
  statusJadwalBadge,
  statusJadwalLabel,
  statusPembayaranBadge,
  statusPembayaranLabel,
  statusTransaksiBadge,
  statusTransaksiLabel,
} from "./format";
import type { Delivery } from "./types";
import styles from "../antarjemput.module.css";

type DetailDialogProps = {
  delivery: Delivery;
  onClose: () => void;
};

export default function DetailDialog({ delivery, onClose }: DetailDialogProps) {
  return (
    <Dialog
      title="Detail Jadwal"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Tutup
        </button>
      }
    >
      <dl className={styles.detailGrid}>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Nomor Nota</dt>
          <dd className={styles.detailValue}>{delivery.nomorNota}</dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Pelanggan</dt>
          <dd className={styles.detailValue}>
            {delivery.namaPelanggan}
            {delivery.nomorTelepon ? (
              <span className={styles.cellSub}>{delivery.nomorTelepon}</span>
            ) : null}
          </dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Jenis</dt>
          <dd className={styles.detailValue}>
            <span className={jenisBadge(delivery.jenis)}>
              {jenisLabel(delivery.jenis)}
            </span>
          </dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Status Jadwal</dt>
          <dd className={styles.detailValue}>
            <span className={statusJadwalBadge(delivery.statusJadwal)}>
              {statusJadwalLabel(delivery.statusJadwal)}
            </span>
          </dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Terjadwal</dt>
          <dd className={styles.detailValue}>{formatWaktu(delivery.waktuJadwal)}</dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Kurir</dt>
          <dd className={styles.detailValue}>{delivery.namaKurir || "-"}</dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Ongkos</dt>
          <dd className={styles.detailValue}>{formatRupiahTight(delivery.ongkos)}</dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Cabang</dt>
          <dd className={styles.detailValue}>{delivery.namaCabang || "-"}</dd>
        </div>
        <div className={`${styles.detailItem} ${styles.detailWide}`}>
          <dt className={styles.detailLabel}>Alamat Tujuan</dt>
          <dd className={styles.detailValue}>
            {delivery.alamatTujuan || delivery.alamat || "-"}
          </dd>
        </div>
        <div className={`${styles.detailItem} ${styles.detailWide}`}>
          <dt className={styles.detailLabel}>Alamat Asal</dt>
          <dd className={styles.detailValue}>{delivery.alamatAsal || "-"}</dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Status Transaksi</dt>
          <dd className={styles.detailValue}>
            <span className={statusTransaksiBadge(delivery.statusTransaksi)}>
              {statusTransaksiLabel(delivery.statusTransaksi)}
            </span>
          </dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Status Pembayaran</dt>
          <dd className={styles.detailValue}>
            <span className={statusPembayaranBadge(delivery.statusPembayaran)}>
              {statusPembayaranLabel(delivery.statusPembayaran)}
            </span>
          </dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Total Harga</dt>
          <dd className={styles.detailValue}>{formatRupiahTight(delivery.totalHarga)}</dd>
        </div>
        <div className={styles.detailItem}>
          <dt className={styles.detailLabel}>Sisa Tagihan</dt>
          <dd className={styles.detailValue}>
            {formatRupiahTight(delivery.sisaTagihan)}
          </dd>
        </div>
      </dl>
    </Dialog>
  );
}
