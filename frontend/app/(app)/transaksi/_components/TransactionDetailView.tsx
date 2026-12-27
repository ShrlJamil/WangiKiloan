"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import Icon from "../../../../components/Icon";
import { formatDateTime, formatRupiah, formatWeightKg } from "../../../../lib/format";
import Dialog from "./Dialog";
import PaymentDialog from "./PaymentDialog";
import ReceiptDialog from "./ReceiptDialog";
import Stepper from "./Stepper";
import { useApi } from "./api";
import { PAYMENT_STATUS_LABEL, PROCESS_STEPS, STATUS_LABEL, paymentBadgeClass, statusBadgeClass, susunStepper } from "./labels";
import { useMenuAccess } from "./useMenuAccess";
import type { PaymentPayload, PaymentResponse, ReceiptData, TransactionDetail } from "./types";
import styles from "../transaksi.module.css";

export default function TransactionDetailView() {
  const params = useParams<{ id: string }>();
  const id = Number(params?.id);
  const router = useRouter();
  const access = useMenuAccess("transaksi");
  const { apiGet, apiSend } = useApi();

  const [tx, setTx] = useState<TransactionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState("");

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [pickupOpen, setPickupOpen] = useState(false);
  const [pickupError, setPickupError] = useState("");

  const load = useCallback(async () => {
    if (!Number.isFinite(id) || id <= 0) {
      setError("Nomor transaksi tidak valid.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const res = await apiGet<TransactionDetail>(`/api/proxy/transactions/${id}`);
    if (!res.ok) {
      if (res.status !== 401) setError(res.pesan);
      setLoading(false);
      return;
    }
    setTx(res.data);
    setLoading(false);
  }, [apiGet, id]);

  useEffect(() => {
    if (access.status === "ready") void load();
  }, [access.status, load]);

  // ?baru=1&cetak=1 dipakai halaman formulir sesudah simpan; bersihkan
  // query supaya muat ulang tidak membuka nota lagi.
  useEffect(() => {
    if (!tx) return;
    const query = new URLSearchParams(window.location.search);
    if (query.get("baru") === "1") setNotice("Transaksi berhasil dibuat.");
    if (query.get("cetak") === "1") setReceiptOpen(true);
    if (query.has("baru") || query.has("cetak")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [tx]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function majukanTahap() {
    if (!tx || busy === "status") return;
    const sebelumnya = tx;
    const proses = sebelumnya.prosesPengerjaan ?? [];
    const berjalan = [...proses].reverse().find((item) => !item.waktuSelesai);
    const tahapSekarang = String(berjalan?.tahap || sebelumnya.tahapProses || "").toUpperCase();
    const posisi = PROCESS_STEPS.indexOf(tahapSekarang as (typeof PROCESS_STEPS)[number]);
    const berikutnya = posisi >= 0 ? PROCESS_STEPS[posisi + 1] : undefined;

    setBusy("status");
    setActionError("");

    // Optimistic update: stepper dan status berpindah seketika,
    // request berjalan di latar tanpa memuat ulang halaman.
    if (berikutnya) {
      const sekarang = new Date().toISOString();
      const statusBaru = berikutnya === "SELESAI" ? "SIAP_DIAMBIL" : "DIPROSES";
      setTx({
        ...sebelumnya,
        statusTransaksi: statusBaru,
        tahapProses: berikutnya,
        waktuSiapDiambil: berikutnya === "SELESAI" ? sekarang : sebelumnya.waktuSiapDiambil,
        prosesPengerjaan: [
          ...proses.map((item) =>
            String(item.tahap).toUpperCase() === tahapSekarang && !item.waktuSelesai
              ? { ...item, waktuSelesai: sekarang }
              : item,
          ),
          { tahap: berikutnya, waktuMulai: sekarang, waktuSelesai: null },
        ],
        riwayatStatus: statusBaru !== sebelumnya.statusTransaksi
          ? [
              ...(sebelumnya.riwayatStatus ?? []),
              {
                statusLama: String(sebelumnya.statusTransaksi),
                statusBaru,
                catatan: `tahap ${berikutnya}`,
                dibuatPada: sekarang,
              },
            ]
          : sebelumnya.riwayatStatus,
      });
    }

    const res = await apiSend(`/api/proxy/transactions/${sebelumnya.idTransaksi}/status`, "PATCH", {});
    if (!res.ok) {
      // Gagal: kembalikan persis ke keadaan sebelum klik.
      setTx(sebelumnya);
      setBusy("");
      if (res.status !== 401) setActionError(res.pesan);
      return;
    }
    setNotice("Tahap proses diperbarui.");
    // Selaraskan dengan data server di latar tanpa keadaan loading.
    // Mutasi sukses sudah mengosongkan cache tabel terkait lewat
    // pembungkus fetch, jadi daftar transaksi ikut segar.
    const segar = await apiGet<TransactionDetail>(`/api/proxy/transactions/${sebelumnya.idTransaksi}`);
    if (segar.ok) setTx(segar.data);
    setBusy("");
  }

  async function catatPengambilan() {
    if (!tx) return;
    setBusy("pickup");
    setPickupError("");
    const res = await apiSend(`/api/proxy/transactions/${tx.idTransaksi}/pickup`, "POST");
    setBusy("");
    if (!res.ok) {
      if (res.status !== 401) setPickupError(res.pesan);
      return;
    }
    setPickupOpen(false);
    setNotice("Pengambilan tercatat.");
    await load();
  }

  async function batalkanTransaksi() {
    if (!tx) return;
    const alasan = cancelReason.trim();
    if (!alasan) {
      setCancelError("Alasan pembatalan wajib diisi.");
      return;
    }
    setBusy("cancel");
    setCancelError("");
    const res = await apiSend(`/api/proxy/transactions/${tx.idTransaksi}/cancel`, "POST", { alasan });
    setBusy("");
    if (!res.ok) {
      if (res.status !== 401) setCancelError(res.pesan);
      return;
    }
    setCancelOpen(false);
    setNotice("Transaksi dibatalkan.");
    await load();
  }

  async function catatPembayaran(payload: PaymentPayload): Promise<{ ok: boolean; message?: string }> {
    if (!tx) return { ok: false, message: "Transaksi belum dimuat." };
    const res = await apiSend<PaymentResponse>(`/api/proxy/transactions/${tx.idTransaksi}/payments`, "POST", payload);
    if (!res.ok) return { ok: false, message: res.pesan };
    const bayar = res.data;
    let pesan = "Pembayaran berhasil dicatat.";
    if (typeof bayar.kembalian === "number" && bayar.kembalian > 0) pesan += ` Kembalian ${formatRupiah(bayar.kembalian)}.`;
    if (typeof bayar.sisaTagihan === "number") pesan += ` Sisa tagihan ${formatRupiah(bayar.sisaTagihan)}.`;
    setNotice(pesan);
    setPaymentOpen(false);
    await load();
    return { ok: true };
  }

  const ambilNota = useCallback(async (preview: boolean) => {
    if (!tx) return { ok: false, pesan: "Transaksi belum dimuat." };
    const res = await apiGet<ReceiptData>(`/api/proxy/transactions/${tx.idTransaksi}/receipt${preview ? "?preview=1" : ""}`);
    if (!res.ok) return { ok: false, pesan: res.status === 401 ? undefined : res.pesan };
    return { ok: true, data: res.data };
  }, [apiGet, tx]);

  async function salinTautan() {
    if (!tx?.tautanPelacakan) return;
    const url = `${window.location.origin}${tx.tautanPelacakan}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Tautan pelacakan disalin.");
    } catch {
      setActionError("Tautan gagal disalin otomatis. Salin manual dari kolom tautan.");
    }
  }

  const bisaUbah = access.permissions?.bisaUbah ?? false;
  const izinPengambilan = access.menu.find((item) => item.kode === "pengambilan")?.izin;
  const bisaPickup = (izinPengambilan?.bisaUbah ?? false)
    && tx?.statusTransaksi === "SIAP_DIAMBIL"
    && (tx?.sisaTagihan ?? 1) === 0;
  const bisaMajukan = !!tx && bisaUbah && (tx.statusTransaksi === "DITERIMA" || tx.statusTransaksi === "DIPROSES");
  const bisaBatal = !!tx && bisaUbah && tx.statusTransaksi === "DITERIMA";
  const bisaBayar = !!tx && (bisaUbah || (izinPengambilan?.bisaUbah ?? false)) && (tx.sisaTagihan ?? 0) > 0 && tx.statusTransaksi !== "DIBATALKAN";

  const steps = susunStepper(tx ? { ...tx, prosesPengerjaan: tx.prosesPengerjaan ?? [] } : null);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Detail Transaksi"
        leading={
          <button type="button" className={styles.backLink} aria-label="Kembali" onClick={() => router.push("/transaksi")}><Icon name="chevron-left" size={20} /></button>
        }
      />

      {access.status === "denied" ? (
        <EmptyCard><p>Anda tidak memiliki access ke halaman ini.</p></EmptyCard>
      ) : access.status === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>{access.error || "Halaman belum bisa dimuat. Coba lagi."}</p>
            <button type="button" className="btn btn-secondary" onClick={access.reload}>Coba lagi</button>
          </div>
        </EmptyCard>
      ) : loading ? (
        <section className={styles.panel}>
          <div className={styles.stateBlock} role="status"><p className={styles.stateText}>Memuat detail transaksi...</p></div>
        </section>
      ) : error ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>{error}</p>
            <button type="button" className="btn btn-secondary" onClick={() => void load()}>Coba lagi</button>
          </div>
        </EmptyCard>
      ) : tx ? (
        <>
          <div className={styles.noticeRow}>
            {notice ? <p role="status" className={`badge badge-green ${styles.notice}`}>{notice}</p> : null}
            {actionError ? <p role="alert" className={styles.errorText}>{actionError}</p> : null}
          </div>

          <div className={styles.detailLayout}>
            <div className={styles.detailMain}>
              <section className={styles.panel}>
                <div className={styles.detailHead}>
                  <div>
                    <h2 className={styles.detailTitle}>{tx.nomorNota}</h2>
                    <div className={styles.badgeRow}>
                      <span className={statusBadgeClass(String(tx.statusTransaksi))}>{STATUS_LABEL[String(tx.statusTransaksi)] || tx.statusTransaksi}</span>
                      <span className={paymentBadgeClass(String(tx.statusPembayaran))}>{PAYMENT_STATUS_LABEL[String(tx.statusPembayaran)] || tx.statusPembayaran}</span>
                    </div>
                  </div>
                  <div className={styles.detailActions}>
                    <button type="button" className="btn btn-secondary" onClick={() => setReceiptOpen(true)}>Cetak Nota</button>
                    {bisaBatal ? <button type="button" className={`btn btn-secondary ${styles.dangerButton}`} onClick={() => { setCancelReason(""); setCancelError(""); setCancelOpen(true); }}>Batalkan Transaksi</button> : null}
                  </div>
                </div>

                <dl className={styles.infoGrid}>
                  <div className={styles.infoItem}>
                    <dt className={styles.infoLabel}>Pelanggan</dt>
                    <dd className={styles.infoValue}>{tx.namaPelanggan}</dd>
                    {tx.nomorTelepon ? <dd className={styles.infoSub}>{tx.nomorTelepon}</dd> : null}
                  </div>
                  <div className={styles.infoItem}>
                    <dt className={styles.infoLabel}>Layanan</dt>
                    <dd className={styles.infoValue}>{tx.namaLayanan || "-"}</dd>
                    {tx.totalKg && tx.totalKg > 0 ? <dd className={styles.infoSub}>{formatWeightKg(tx.totalKg)}</dd> : null}
                    {tx.totalItem && tx.totalItem > 0 ? <dd className={styles.infoSub}>{tx.totalItem} item</dd> : null}
                  </div>
                  <div className={styles.infoItem}>
                    <dt className={styles.infoLabel}>Cabang</dt>
                    <dd className={styles.infoValue}>{tx.namaCabang || "-"}</dd>
                  </div>
                  <div className={styles.infoItem}>
                    <dt className={styles.infoLabel}>Waktu terima</dt>
                    <dd className={styles.infoValue}>{formatDateTime(tx.tanggalMasuk)}</dd>
                  </div>
                  <div className={styles.infoItem}>
                    <dt className={styles.infoLabel}>Estimasi selesai</dt>
                    <dd className={`${styles.infoValue}${tx.terlambat ? ` ${styles.estimateLate}` : ""}`}>{formatDateTime(tx.estimasiSelesai)}</dd>
                  </div>
                  <div className={styles.infoItem}>
                    <dt className={styles.infoLabel}>Total</dt>
                    <dd className={styles.infoValue}>{formatRupiah(tx.totalHarga)}</dd>
                  </div>
                </dl>

                {tx.alasanPembatalan ? (
                  <p className={styles.errorText} style={{ marginTop: 14 }}>Alasan pembatalan: {tx.alasanPembatalan}</p>
                ) : null}

                {tx.detail && tx.detail.length > 0 ? (
                  <div className={styles.subSection}>
                    <h3 className={styles.subTitle}>Rincian layanan</h3>
                    <div className={styles.detailTableWrap}>
                      <table className={styles.detailTable}>
                        <thead><tr><th>Layanan</th><th>Qty / Berat</th><th className={styles.moneyHead}>Tarif</th><th className={styles.moneyHead}>Subtotal</th></tr></thead>
                        <tbody>
                          {tx.detail.map((line, idx) => (
                            <tr key={line.idDetail ?? idx}>
                              <td data-label="Layanan">{line.namaLayanan}</td>
                              <td data-label="Jumlah/Berat">
                                {line.jumlahKg != null && line.jumlahKg > 0
                                  ? formatWeightKg(line.jumlahKg)
                                  : line.jumlahItem != null ? `${line.jumlahItem} item` : "-"}
                              </td>
                              <td className={styles.moneyCell} data-label="Tarif">{formatRupiah(line.tarifSaatTransaksi)}</td>
                              <td className={styles.moneyCell} data-label="Subtotal">{formatRupiah(line.subtotal)}</td>
                            </tr>
                          ))}
                          <tr className={styles.totalRow}><td colSpan={3}>Subtotal</td><td className={styles.moneyCell} data-label="Subtotal">{formatRupiah(tx.subtotal)}</td></tr>
                          {tx.nilaiDiskon > 0 ? <tr className={styles.totalRow}><td colSpan={3}>Diskon</td><td className={styles.moneyCell} data-label="Diskon">-{formatRupiah(tx.nilaiDiskon)}</td></tr> : null}
                          {tx.potonganPoin > 0 ? <tr className={styles.totalRow}><td colSpan={3}>Potongan poin</td><td className={styles.moneyCell} data-label="Potongan poin">-{formatRupiah(tx.potonganPoin)}</td></tr> : null}
                          {tx.ongkosAntarJemput > 0 ? <tr className={styles.totalRow}><td colSpan={3}>Ongkos antar-jemput</td><td className={styles.moneyCell} data-label="Ongkos">+{formatRupiah(tx.ongkosAntarJemput)}</td></tr> : null}
                          <tr className={styles.totalRow}><td colSpan={3}>Total</td><td className={styles.moneyCell} data-label="Total">{formatRupiah(tx.totalHarga)}</td></tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </section>

              <section className={styles.panel}>
                <div className={styles.sectionHead}>
                  <h3 className={styles.sectionTitle}>Proses Pengerjaan</h3>
                </div>
                {tx.statusTransaksi === "DIBATALKAN" ? (
                  <p className={styles.hintText}>Dibatalkan</p>
                ) : (
                  <>
                    <Stepper steps={steps} />
                    <div className={styles.inlineActions} style={{ marginTop: 16 }}>
                      {bisaMajukan ? (
                        <button type="button" className="btn btn-primary" onClick={() => void majukanTahap()} disabled={busy === "status"}>
                          {busy === "status" ? "Memproses..." : "Majukan Tahap"}
                        </button>
                      ) : null}
                      {bisaPickup ? (
                        <button type="button" className="btn btn-secondary" onClick={() => { setPickupError(""); setPickupOpen(true); }}>
                          Catat Pengambilan
                        </button>
                      ) : null}
                    </div>
                    {tx.statusTransaksi === "SIAP_DIAMBIL" && (tx.sisaTagihan ?? 0) > 0 ? (
                      <p className={styles.formHint} style={{ marginTop: 8 }}>Pengambilan hanya bisa dicatat setelah tagihan lunas.</p>
                    ) : null}
                  </>
                )}
              </section>

              {tx.riwayatStatus && tx.riwayatStatus.length > 0 ? (
                <section className={styles.panel}>
                  <div className={styles.sectionHead}><h3 className={styles.sectionTitle}>Riwayat Status</h3></div>
                  <ol className={styles.historyList}>
                    {tx.riwayatStatus.map((r, idx) => (
                      <li key={idx} className={styles.historyItem}>
                        <span className={styles.historyText}>
                          {r.statusLama ? `${STATUS_LABEL[r.statusLama] || r.statusLama} → ` : ""}
                          <strong>{STATUS_LABEL[r.statusBaru || ""] || r.statusBaru || "-"}</strong>
                          {r.pegawai ? `, ${r.pegawai}` : ""}
                          {r.catatan ? `, ${r.catatan}` : ""}
                        </span>
                        <span className={styles.historyTime}>{r.dibuatPada ? formatDateTime(r.dibuatPada) : ""}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              ) : null}

              {tx.tautanPelacakan ? (
                <section className={styles.panel}>
                  <div className={styles.sectionHead}><h3 className={styles.sectionTitle}>Tautan Pelacakan Pelanggan</h3></div>
                  <div className={styles.trackingRow}>
                    <input className={styles.input} readOnly value={tx.tautanPelacakan} aria-label="Tautan pelacakan pelanggan" />
                    <button type="button" className="btn btn-secondary" onClick={() => void salinTautan()}>Salin Tautan</button>
                  </div>
                </section>
              ) : null}
            </div>

            <aside className={styles.detailAside}>
              <section className={styles.panel}>
                <div className={styles.sectionHead}>
                  <h3 className={styles.sectionTitle}>Pembayaran</h3>
                </div>
                {tx.pembayaran && tx.pembayaran.length > 0 ? (
                  <div className={styles.paymentList}>
                    {tx.pembayaran.map((p) => (
                      <div key={p.idPembayaran} className={styles.paymentCard}>
                        <div className={styles.paymentTop}>
                          <span className={styles.paymentAmount}>{formatRupiah(p.jumlahBayar)}</span>
                          <span className="badge badge-gray">{p.metode}{p.skema ? ` / ${p.skema}` : ""}</span>
                        </div>
                        <div className={styles.paymentMeta}>{formatDateTime(p.tanggalBayar)}</div>
                        {p.uangDiterima != null ? <div className={styles.paymentMeta}>Diterima {formatRupiah(p.uangDiterima)}{p.kembalian != null ? `, kembalian ${formatRupiah(p.kembalian)}` : ""}</div> : null}
                        {p.namaPengirim ? <div className={styles.paymentMeta}>Pengirim {p.namaPengirim}{p.bankPengirim ? ` (${p.bankPengirim})` : ""}</div> : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className={styles.hintText}>Belum ada pembayaran tercatat.</p>
                )}

                <div className={(tx.sisaTagihan ?? 0) > 0 ? styles.sisaBoxDue : styles.sisaBox}>
                  <span className={styles.sisaLabel}>Sisa Pembayaran</span>
                  <strong className={styles.sisaValue}>{formatRupiah(tx.sisaTagihan)}</strong>
                </div>
                <dl className={styles.infoGrid} style={{ marginTop: 12 }}>
                  <div className={styles.infoItem}><dt className={styles.infoLabel}>Total harga</dt><dd className={styles.infoValue}>{formatRupiah(tx.totalHarga)}</dd></div>
                  <div className={styles.infoItem}><dt className={styles.infoLabel}>Terbayar</dt><dd className={styles.infoValue}>{formatRupiah(tx.totalTerbayar)}</dd></div>
                </dl>

                {bisaBayar ? (
                  <button type="button" className="btn btn-primary" style={{ width: "100%", marginTop: 12 }} onClick={() => setPaymentOpen(true)}>
                    Catat Pembayaran
                  </button>
                ) : null}
              </section>
            </aside>
          </div>
        </>
      ) : null}

      {paymentOpen && tx ? (
        <PaymentDialog transaction={tx} nomorNota={tx.nomorNota} config={access.config} onClose={() => setPaymentOpen(false)} onSubmit={catatPembayaran} />
      ) : null}

      {receiptOpen ? <ReceiptDialog onFetch={ambilNota} nomorNota={tx?.nomorNota} onClose={() => setReceiptOpen(false)} /> : null}

      {cancelOpen && tx ? (
        <Dialog
          title="Batalkan Transaksi"
          onClose={() => { if (busy !== "cancel") setCancelOpen(false); }}
          dismissible={busy !== "cancel"}
          footer={<>
            <button type="button" className="btn btn-secondary" onClick={() => setCancelOpen(false)} disabled={busy === "cancel"}>Batal</button>
            <button type="button" className="btn btn-primary" onClick={() => void batalkanTransaksi()} disabled={busy === "cancel"}>
              {busy === "cancel" ? "Memproses..." : "Batalkan Transaksi"}
            </button>
          </>}
        >
          <div className={styles.form}>
            <p className={styles.hintText}>Pembatalan hanya berlaku untuk transaksi berstatus Diterima. Voucher dan poin yang terpakai dikembalikan oleh server.</p>
            <div className={styles.readonlyField}>
              <span className={styles.fieldLabel}>Nota</span>
              <span className={styles.readonlyValue}>{tx.nomorNota} — {tx.namaPelanggan}</span>
            </div>
            <label className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Alasan pembatalan <span className={styles.requiredMark}>*</span></span>
              <textarea className={styles.textarea} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Contoh: pelanggan membatalkan" />
            </label>
            {cancelError ? <p className={styles.formError} role="alert">{cancelError}</p> : null}
          </div>
        </Dialog>
      ) : null}

      {pickupOpen && tx ? (
        <Dialog
          title="Catat Pengambilan"
          onClose={() => { if (busy !== "pickup") setPickupOpen(false); }}
          dismissible={busy !== "pickup"}
          footer={<>
            <button type="button" className="btn btn-secondary" onClick={() => setPickupOpen(false)} disabled={busy === "pickup"}>Batal</button>
            <button type="button" className="btn btn-primary" onClick={() => void catatPengambilan()} disabled={busy === "pickup"}>
              {busy === "pickup" ? "Memproses..." : "Konfirmasi Pengambilan"}
            </button>
          </>}
        >
          <div className={styles.form}>
            <p className={styles.hintText}>Cucian {tx.nomorNota} untuk {tx.namaPelanggan} akan ditandai sudah diambil.</p>
            {pickupError ? <p className={styles.formError} role="alert">{pickupError}</p> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
