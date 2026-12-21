"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyCard } from "../../../../components/EmptyPage";
import {
  formatDate,
  formatDateTime,
  formatRupiah,
  formatWeightKg,
} from "../../../../lib/format";
import AddressFormDialog from "./AddressFormDialog";
import Dialog from "./Dialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import {
  paymentStatusBadge,
  paymentStatusLabel,
  transactionStatusBadge,
  transactionStatusLabel,
} from "./labels";
import type {
  Address,
  Customer,
  CustomerTransaction,
  MenuPermissions,
} from "./types";
import styles from "../pelanggan.module.css";

type CustomerDetailPanelProps = {
  customer: Customer;
  permissions: MenuPermissions;
  showPaket: boolean;
  showPoin: boolean;
  antarJemput: boolean;
  onClose: () => void;
  onEdit: () => void;
  onCustomerChanged: () => void;
  onUnauthorized: () => void;
};

type ListState<T> = {
  items: T[];
  loading: boolean;
  error: string;
};

const EMPTY_ADDRESSES: ListState<Address> = { items: [], loading: false, error: "" };
const EMPTY_TRANSACTIONS: ListState<CustomerTransaction> = {
  items: [],
  loading: false,
  error: "",
};

function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

function formatNumber(value: number): string {
  return value.toLocaleString("id-ID");
}

export default function CustomerDetailPanel({
  customer,
  permissions,
  showPaket,
  showPoin,
  antarJemput,
  onClose,
  onEdit,
  onCustomerChanged,
  onUnauthorized,
}: CustomerDetailPanelProps) {
  const [addresses, setAddresses] = useState<ListState<Address>>(EMPTY_ADDRESSES);
  const [transactions, setTransactions] =
    useState<ListState<CustomerTransaction>>(EMPTY_TRANSACTIONS);
  const [addressForm, setAddressForm] = useState<{ address: Address | null } | null>(
    null,
  );
  const [confirmTarget, setConfirmTarget] = useState<Address | null>(null);
  const [busyAddressId, setBusyAddressId] = useState<number | null>(null);
  const [addressActionError, setAddressActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [showAllHistory, setShowAllHistory] = useState(false);

  const addressSeqRef = useRef(0);
  const transactionSeqRef = useRef(0);
  const rootRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      titleRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [customer.idPelanggan]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const loadAddresses = useCallback(async () => {
    if (!antarJemput) return;
    const seq = ++addressSeqRef.current;
    setAddresses((previous) => ({ ...previous, loading: true, error: "" }));
    try {
      const response = await fetch(
        `/api/proxy/customers/${customer.idPelanggan}/addresses`,
        { cache: "no-store" },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: Address[];
        pesan?: string;
      };
      if (addressSeqRef.current !== seq) return;
      if (response.status === 404) {
        setAddresses({
          items: [],
          loading: false,
          error: "Fitur antar-jemput tidak aktif di paket ini.",
        });
        return;
      }
      if (!response.ok) {
        setAddresses({
          items: [],
          loading: false,
          error: payload.pesan || "Alamat pelanggan belum bisa dimuat.",
        });
        return;
      }
      setAddresses({
        items: Array.isArray(payload.data) ? payload.data : [],
        loading: false,
        error: "",
      });
    } catch {
      if (addressSeqRef.current !== seq) return;
      setAddresses({
        items: [],
        loading: false,
        error: "Server belum bisa dihubungi. Coba lagi.",
      });
    }
  }, [antarJemput, customer.idPelanggan, onUnauthorized]);

  const loadTransactions = useCallback(async () => {
    const seq = ++transactionSeqRef.current;
    setTransactions((previous) => ({ ...previous, loading: true, error: "" }));
    try {
      const response = await fetch(
        `/api/proxy/customers/${customer.idPelanggan}/transactions`,
        { cache: "no-store" },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: CustomerTransaction[];
        pesan?: string;
      };
      if (transactionSeqRef.current !== seq) return;
      if (!response.ok) {
        setTransactions({
          items: [],
          loading: false,
          error: payload.pesan || "Riwayat transaksi belum bisa dimuat.",
        });
        return;
      }
      setTransactions({
        items: Array.isArray(payload.data) ? payload.data : [],
        loading: false,
        error: "",
      });
    } catch {
      if (transactionSeqRef.current !== seq) return;
      setTransactions({
        items: [],
        loading: false,
        error: "Server belum bisa dihubungi. Coba lagi.",
      });
    }
  }, [customer.idPelanggan, onUnauthorized]);

  useEffect(() => {
    void loadAddresses();
  }, [loadAddresses]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  async function jadikanUtama(address: Address) {
    setBusyAddressId(address.idAlamat);
    setAddressActionError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/proxy/customers/${customer.idPelanggan}/addresses/${address.idAlamat}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ utama: true }),
        },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as { pesan?: string };
      if (!response.ok) {
        setAddressActionError(payload.pesan || "Alamat utama belum bisa diubah.");
        return;
      }
      setNotice("Alamat utama diperbarui.");
      await loadAddresses();
      onCustomerChanged();
    } catch {
      setAddressActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setBusyAddressId(null);
    }
  }

  async function nonaktifkan(address: Address) {
    setBusyAddressId(address.idAlamat);
    setAddressActionError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/proxy/customers/${customer.idPelanggan}/addresses/${address.idAlamat}`,
        { method: "DELETE" },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as { pesan?: string };
      if (!response.ok) {
        setAddressActionError(payload.pesan || "Alamat belum bisa dinonaktifkan.");
        return;
      }
      setConfirmTarget(null);
      setNotice("Alamat dinonaktifkan dan tidak dipakai untuk jadwal baru.");
      await loadAddresses();
      onCustomerChanged();
    } catch {
      setAddressActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setBusyAddressId(null);
    }
  }

  function addressActions(address: Address): RowAction[] {
    if (busyAddressId === address.idAlamat) return [];
    const actions: RowAction[] = [];
    if (permissions.bisaUbah) {
      actions.push({
        key: "edit",
        label: "Ubah alamat",
        onSelect: () => setAddressForm({ address }),
      });
      if (!address.utama) {
        actions.push({
          key: "main",
          label: "Jadikan alamat utama",
          onSelect: () => void jadikanUtama(address),
        });
      }
    }
    if (permissions.bisaHapus) {
      actions.push({
        key: "deactivate",
        label: "Nonaktifkan alamat",
        onSelect: () => setConfirmTarget(address),
      });
    }
    return actions;
  }

  const visibleTransactions = showAllHistory
    ? transactions.items
    : transactions.items.slice(0, 5);

  return (
    <section
      ref={rootRef}
      className={`${styles.panel} ${styles.detailPanel}`}
      aria-labelledby={`detail-${customer.idPelanggan}`}
    >
      <div className={styles.detailHead}>
        <div>
          <h2
            id={`detail-${customer.idPelanggan}`}
            ref={titleRef}
            tabIndex={-1}
            className={styles.detailTitle}
          >
            {customer.nama}
          </h2>
          <p className={styles.detailMeta}>
            {customer.nomorTelepon}, terdaftar {formatDate(customer.tanggalDaftar)}
          </p>
          {customer.alamatUtama ? (
            <p className={styles.detailMeta}>{customer.alamatUtama}</p>
          ) : null}
        </div>
        <div className={styles.detailActions}>
          {permissions.bisaUbah ? (
            <button type="button" className="btn btn-secondary" onClick={onEdit}>
              Ubah Pelanggan
            </button>
          ) : null}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>

      <div className={styles.statGrid}>
        {showPaket ? (
          <div className={styles.statItem}>
            <span className={styles.statLabel}>Paket</span>
            <span className={styles.statValue}>
              {customer.namaPaketAktif || "-"}
            </span>
          </div>
        ) : null}
        {showPaket ? (
          <div className={styles.statItem}>
            <span className={styles.statLabel}>Saldo</span>
            <span className={styles.statValue}>
              {formatRupiahTight(customer.sisaSaldo)}
            </span>
          </div>
        ) : null}
        {showPaket && customer.sisaKuotaKg > 0 ? (
          <div className={styles.statItem}>
            <span className={styles.statLabel}>Kuota</span>
            <span className={styles.statValue}>
              {formatWeightKg(customer.sisaKuotaKg)}
            </span>
          </div>
        ) : null}
        {showPoin ? (
          <div className={styles.statItem}>
            <span className={styles.statLabel}>Poin</span>
            <span className={styles.statValue}>
              {formatNumber(customer.saldoPoin)}
            </span>
          </div>
        ) : null}
        <div className={styles.statItem}>
          <span className={styles.statLabel}>Pesanan</span>
          <span className={styles.statValue}>
            {formatNumber(customer.jumlahPesanan)}
          </span>
        </div>
      </div>

      {customer.catatan ? (
        <p className={styles.detailNote}>Catatan: {customer.catatan}</p>
      ) : null}

      {notice ? (
        <p role="status" className={`badge badge-green ${styles.notice}`}>
          {notice}
        </p>
      ) : null}

      {antarJemput ? (
        <section className={styles.detailSection} aria-label="Alamat antar-jemput">
          <div className={styles.sectionHead}>
            <div>
              <h3 className={styles.sectionTitle}>Alamat Antar-Jemput</h3>
              <p className={styles.sectionHint}>
                Alamat nonaktif tidak dipakai untuk jadwal baru.
              </p>
            </div>
            {permissions.bisaBuat ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setAddressForm({ address: null })}
              >
                Alamat Baru
              </button>
            ) : null}
          </div>

          {addressActionError ? (
            <p className={styles.errorText} role="alert">
              {addressActionError}
            </p>
          ) : null}

          {addresses.loading ? (
            <p className={styles.hintText}>Memuat alamat...</p>
          ) : addresses.error ? (
            <div className={styles.stateBlock}>
              <p className={styles.errorText}>{addresses.error}</p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void loadAddresses()}
              >
                Coba lagi
              </button>
            </div>
          ) : addresses.items.length === 0 ? (
            <EmptyCard>
              <p>
                Belum ada alamat antar-jemput. Tambahkan alamat pertama lewat
                tombol Alamat Baru.
              </p>
            </EmptyCard>
          ) : (
            <div className={styles.addressList}>
              {addresses.items.map((address) => (
                <article className={styles.addressCard} key={address.idAlamat}>
                  <div className={styles.addressBody}>
                    <div className={styles.addressTop}>
                      <span className={styles.addressLabel}>{address.label}</span>
                      {address.utama ? (
                        <span className="badge badge-blue">Utama</span>
                      ) : null}
                      {address.luarWilayah ? (
                        <span className="badge badge-gray">Luar provinsi</span>
                      ) : null}
                    </div>
                    <p className={styles.addressText}>
                      {address.teksLengkap || address.wilayah || "Alamat belum diisi"}
                    </p>
                  </div>
                  <RowActionsMenu
                    actions={addressActions(address)}
                    label={`Aksi alamat ${address.label}`}
                  />
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <section className={styles.detailSection} aria-label="Riwayat transaksi">
        <div className={styles.sectionHead}>
          <h3 className={styles.sectionTitle}>Riwayat Transaksi</h3>
        </div>
        {transactions.loading ? (
          <p className={styles.hintText}>Memuat riwayat transaksi...</p>
        ) : transactions.error ? (
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>{transactions.error}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadTransactions()}
            >
              Coba lagi
            </button>
          </div>
        ) : transactions.items.length === 0 ? (
          <EmptyCard>
            <p>Belum ada transaksi untuk pelanggan ini.</p>
          </EmptyCard>
        ) : (
          <>
            <div className={styles.historyTableWrap}>
              <table className={styles.historyTable} aria-label="Riwayat transaksi pelanggan">
                <thead>
                  <tr>
                    <th>Nota</th>
                    <th>Layanan</th>
                    <th>Berat / Item</th>
                    <th>Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTransactions.map((transaction) => {
                    const jumlah =
                      (transaction.totalKg ?? 0) > 0
                        ? formatWeightKg(transaction.totalKg ?? 0)
                        : (transaction.totalItem ?? 0) > 0
                          ? `${formatNumber(transaction.totalItem ?? 0)} item`
                          : "-";
                    return (
                      <tr key={transaction.idTransaksi}>
                        <td data-label="Nota">
                          <span className={styles.historyNota}>
                            {transaction.nomorNota}
                          </span>
                          <span className={styles.historySub}>
                            {formatDateTime(transaction.tanggalMasuk)}
                          </span>
                        </td>
                        <td data-label="Layanan">{transaction.namaLayanan || "-"}</td>
                        <td data-label="Berat / Item">{jumlah}</td>
                        <td data-label="Total">
                          {formatRupiahTight(transaction.totalHarga)}
                          {transaction.sisaTagihan > 0 ? (
                            <span className={styles.historySub}>
                              Sisa {formatRupiahTight(transaction.sisaTagihan)}
                            </span>
                          ) : null}
                        </td>
                        <td data-label="Status">
                          <span
                            className={`badge ${transactionStatusBadge(transaction.statusTransaksi)}`}
                          >
                            {transactionStatusLabel(transaction.statusTransaksi)}
                          </span>
                          <span className={styles.historySub}>
                            <span
                              className={`badge ${paymentStatusBadge(transaction.statusPembayaran)}`}
                            >
                              {paymentStatusLabel(transaction.statusPembayaran)}
                            </span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {transactions.items.length > 5 ? (
              <button
                type="button"
                className={styles.showMoreButton}
                onClick={() => setShowAllHistory((value) => !value)}
              >
                {showAllHistory
                  ? "Tampilkan lebih sedikit"
                  : `Tampilkan semua (${transactions.items.length})`}
              </button>
            ) : null}
          </>
        )}
      </section>

      {addressForm ? (
        <AddressFormDialog
          customerId={customer.idPelanggan}
          address={addressForm.address}
          hasAddresses={addresses.items.length > 0}
          onClose={() => setAddressForm(null)}
          onSaved={() => {
            setAddressForm(null);
            setNotice("Alamat tersimpan.");
            void loadAddresses();
            onCustomerChanged();
          }}
          onUnauthorized={onUnauthorized}
        />
      ) : null}

      {confirmTarget ? (
        <Dialog
          title="Nonaktifkan Alamat"
          onClose={() => setConfirmTarget(null)}
          dismissible={busyAddressId === null}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmTarget(null)}
                disabled={busyAddressId !== null}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void nonaktifkan(confirmTarget)}
                disabled={busyAddressId !== null}
              >
                {busyAddressId !== null ? "Memproses..." : "Nonaktifkan"}
              </button>
            </>
          }
        >
          <p className={styles.confirmText}>
            Alamat {confirmTarget.label} akan dinonaktifkan dan tidak dipakai
            untuk jadwal antar-jemput baru. Riwayat jadwal lama tetap tersimpan.
          </p>
        </Dialog>
      ) : null}
    </section>
  );
}
