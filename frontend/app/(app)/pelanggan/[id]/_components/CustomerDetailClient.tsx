"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../../components/EmptyPage";
import {
  formatDate,
  formatDateTime,
  formatRupiah,
  formatWeightKg,
} from "../../../../../lib/format";
import CustomerFormDialog from "../../_components/CustomerFormDialog";
import RowActionsMenu, { type RowAction } from "../../_components/RowActionsMenu";
import {
  paymentStatusBadge,
  paymentStatusLabel,
  transactionStatusBadge,
  transactionStatusLabel,
} from "../../_components/labels";
import type {
  AppConfig,
  Customer,
  CustomerTransaction,
  LoyaltyDetail,
  MenuItem,
  MenuPermissions,
  PageStatus,
  SubscriptionDetail,
  SubscriptionPackage,
} from "../../_components/types";
import AddressSection from "./AddressSection";
import RedeemPointsDialog from "./RedeemPointsDialog";
import TopUpDialog from "./TopUpDialog";
import WhatsAppReminderDialog from "./WhatsAppReminderDialog";
import styles from "../../pelanggan.module.css";
import Pagination, { usePagination } from "../../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../../lib/session-cache";
import Icon from "../../../../../components/Icon";

const MENU_CODE = "pelanggan";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";

function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

function formatNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString("id-ID") : "0";
}

function signedRupiah(value: number): string {
  if (!value) return "-";
  return `${value > 0 ? "+" : "-"}${formatRupiahTight(Math.abs(value))}`;
}

function signedWeight(value: number): string {
  if (!value) return "-";
  return `${value > 0 ? "+" : "-"}${formatWeightKg(Math.abs(value))}`;
}

function mutasiJenisLabel(value: string): string {
  if (value === "PEMBELIAN") return "Pembelian";
  if (value === "PEMOTONGAN") return "Pemotongan";
  if (value === "PENYESUAIAN") return "Penyesuaian";
  return value || "-";
}

function metodeLabel(value: string): string {
  if (value === "TUNAI") return "Tunai";
  if (value === "TRANSFER") return "Transfer";
  if (value === "QRIS") return "QRIS";
  if (value === "SALDO") return "Saldo";
  return value || "-";
}

export default function CustomerDetailClient({
  customerId,
}: {
  customerId: number;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [menuMap, setMenuMap] = useState<Map<string, MenuPermissions>>(new Map());
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [customerLoading, setCustomerLoading] = useState(true);
  const [customerError, setCustomerError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [transactions, setTransactions] = useState<CustomerTransaction[]>([]);
  const [transactionsLoading, setTransactionsLoading] = useState(true);
  const [transactionsError, setTransactionsError] = useState("");
  const [subscription, setSubscription] = useState<SubscriptionDetail | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [subscriptionError, setSubscriptionError] = useState("");
  const [packages, setPackages] = useState<SubscriptionPackage[]>([]);
  const [packagesError, setPackagesError] = useState("");
  const [loyalty, setLoyalty] = useState<LoyaltyDetail | null>(null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);
  const [loyaltyError, setLoyaltyError] = useState("");
  const [customerForm, setCustomerForm] = useState<{ customer: Customer } | null>(
    null,
  );
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [redeemTarget, setRedeemTarget] = useState<{
    transactionId: number | null;
  } | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<{
    transactionId: number | null;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setStatus("loading");
      setStatusMessage("");
      setPermissions(null);
      setMenuMap(new Map());
      setConfig(null);

      try {
        const [menuResponse, configResponse] = await Promise.all([
          cachedSessionFetch("/api/proxy/menu", {
            cache: "no-store",
            signal: controller.signal,
          }),
          cachedSessionFetch("/api/proxy/config", {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);
        if (menuResponse.status === 401 || configResponse.status === 401) {
          redirectToLogin();
          return;
        }
        const menuPayload = (await menuResponse.json().catch(() => ({}))) as {
          data?: MenuItem[];
          pesan?: string;
        };
        const configPayload = configResponse.ok
          ? ((await configResponse.json().catch(() => null)) as AppConfig | null)
          : null;
        if (controller.signal.aborted) return;
        if (!menuResponse.ok) {
          setStatus("error");
          setStatusMessage(menuPayload.pesan || MENU_ERROR_FALLBACK);
          return;
        }
        const menuList = Array.isArray(menuPayload.data) ? menuPayload.data : [];
        const item = menuList.find((entry) => entry.kode === MENU_CODE);
        if (!item || !item.izin?.bisaBaca) {
          setStatus("denied");
          return;
        }
        setPermissions(item.izin);
        setMenuMap(new Map(menuList.map((entry) => [entry.kode, entry.izin])));
        setConfig(configPayload);
        setStatus("ready");
      } catch {
        if (controller.signal.aborted) return;
        setStatus("error");
        setStatusMessage(MENU_ERROR_FALLBACK);
      }
    }

    void load();
    return () => controller.abort();
  }, [redirectToLogin, reloadKey]);

  const loadCustomer = useCallback(async () => {
    if (!Number.isInteger(customerId) || customerId <= 0) {
      setCustomerLoading(false);
      setNotFound(true);
      return;
    }
    setCustomerLoading(true);
    setCustomerError("");
    setNotFound(false);
    try {
      // Belum ada endpoint satu pelanggan; daftar dibaca lalu dicari id.
      const response = await fetch("/api/proxy/customers", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: Customer[];
        pesan?: string;
      };
      if (!response.ok) {
        setCustomerError(payload.pesan || "Data pelanggan belum bisa dimuat.");
        return;
      }
      const found = (Array.isArray(payload.data) ? payload.data : []).find(
        (item) => item.idPelanggan === customerId,
      );
      if (!found) {
        setNotFound(true);
        return;
      }
      setCustomer(found);
    } catch {
      setCustomerError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setCustomerLoading(false);
    }
  }, [customerId, redirectToLogin]);

  const loadTransactions = useCallback(async () => {
    if (!Number.isInteger(customerId) || customerId <= 0) {
      setTransactionsLoading(false);
      return;
    }
    setTransactionsLoading(true);
    setTransactionsError("");
    try {
      const response = await fetch(
        `/api/proxy/customers/${customerId}/transactions`,
        { cache: "no-store" },
      );
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: CustomerTransaction[];
        pesan?: string;
      };
      if (!response.ok) {
        setTransactionsError(
          payload.pesan || "Riwayat transaksi belum bisa dimuat.",
        );
        return;
      }
      setTransactions(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      setTransactionsError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setTransactionsLoading(false);
    }
  }, [customerId, redirectToLogin]);

  const loadSubscription = useCallback(
    async (muatPaket: boolean) => {
      if (!Number.isInteger(customerId) || customerId <= 0) return;
      setSubscriptionLoading(true);
      setSubscriptionError("");
      setPackagesError("");
      try {
        const requests: Promise<Response>[] = [
          fetch(`/api/proxy/subscriptions/${customerId}`, {
            cache: "no-store",
          }),
        ];
        if (muatPaket) {
          requests.push(
            fetch("/api/proxy/subscriptions/packages", { cache: "no-store" }),
          );
        }
        const [detailResponse, packagesResponse] = await Promise.all(requests);
        if (detailResponse.status === 401) {
          redirectToLogin();
          return;
        }
        const detailPayload = (await detailResponse.json().catch(() => ({}))) as
          | (SubscriptionDetail & { pesan?: string })
          | { pesan?: string };
        if (!detailResponse.ok) {
          setSubscriptionError(
            (detailPayload as { pesan?: string }).pesan ||
              "Data paket langganan belum bisa dimuat.",
          );
          return;
        }
        setSubscription(detailPayload as SubscriptionDetail);
        if (packagesResponse) {
          if (packagesResponse.status === 401) {
            redirectToLogin();
            return;
          }
          const packagePayload = (await packagesResponse.json().catch(() => ({}))) as {
            data?: SubscriptionPackage[];
            pesan?: string;
          };
          if (!packagesResponse.ok) {
            setPackagesError(
              packagePayload.pesan || "Daftar paket belum bisa dimuat.",
            );
            return;
          }
          setPackages(Array.isArray(packagePayload.data) ? packagePayload.data : []);
        }
      } catch {
        setSubscriptionError("Server belum bisa dihubungi. Coba lagi.");
      } finally {
        setSubscriptionLoading(false);
      }
    },
    [customerId, redirectToLogin],
  );

  const loadLoyalty = useCallback(async () => {
    if (!Number.isInteger(customerId) || customerId <= 0) return;
    setLoyaltyLoading(true);
    setLoyaltyError("");
    try {
      const response = await fetch(`/api/proxy/loyalty/${customerId}`, {
        cache: "no-store",
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as
        | (LoyaltyDetail & { pesan?: string })
        | { pesan?: string };
      if (!response.ok) {
        setLoyaltyError(
          (payload as { pesan?: string }).pesan ||
            "Data poin loyalitas belum bisa dimuat.",
        );
        return;
      }
      setLoyalty(payload as LoyaltyDetail);
    } catch {
      setLoyaltyError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setLoyaltyLoading(false);
    }
  }, [customerId, redirectToLogin]);

  const paketFitur = config?.fiturOpsional?.paketLanggananDanSaldoPelanggan === true;
  const paketMenu = menuMap.get("paket-langganan");
  const bisaLihatPaket = paketFitur && Boolean(paketMenu?.bisaBaca);
  const bisaTopUp = bisaLihatPaket && Boolean(paketMenu?.bisaBuat);
  const loyalitasFitur = config?.fiturOpsional?.programLoyalitas === true;
  const loyalitasMenu = menuMap.get("program-loyalitas");
  const bisaLihatPoin = loyalitasFitur && Boolean(loyalitasMenu?.bisaBaca);
  const whatsappFitur = config?.fiturOpsional?.notifikasiWhatsapp === true;
  const antarJemput = config?.fiturOpsional?.antarJemput === true;
  const bisaUbahPelanggan = permissions?.bisaUbah ?? false;

  useEffect(() => {
    if (status !== "ready") return;
    void loadCustomer();
    void loadTransactions();
  }, [status, loadCustomer, loadTransactions]);

  useEffect(() => {
    if (status !== "ready" || !bisaLihatPaket) return;
    void loadSubscription(bisaTopUp);
  }, [status, bisaLihatPaket, bisaTopUp, loadSubscription]);

  useEffect(() => {
    if (status !== "ready" || !bisaLihatPoin) return;
    void loadLoyalty();
  }, [status, bisaLihatPoin, loadLoyalty]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const paymentMethods = useMemo(() => {
    const methods = [{ value: "TUNAI", label: "Tunai" }];
    if (config?.fiturOpsional?.pembayaranTransfer === true) {
      methods.push({ value: "TRANSFER", label: "Transfer" });
    }
    if (config?.fiturOpsional?.pembayaranQris === true) {
      methods.push({ value: "QRIS", label: "QRIS" });
    }
    return methods;
  }, [config]);

  const activeSaldo = useMemo(
    () => (subscription?.data ?? []).filter((item) => item.masihBerlaku),
    [subscription],
  );
  const namaPaketAktif = useMemo(
    () => Array.from(new Set(activeSaldo.map((item) => item.namaPaket))).join(", "),
    [activeSaldo],
  );
  const berlakuSampai = useMemo(() => {
    const dates = activeSaldo
      .map((item) => item.tanggalBerakhir)
      .filter(Boolean)
      .sort();
    return dates[0] ?? "";
  }, [activeSaldo]);
  const txHistoryPage = usePagination(transactions, 10, "");
  const mutationPage = usePagination(subscription?.mutasi ?? [], 10, "");
  const pointPage = usePagination(loyalty?.riwayat ?? [], 10, "");

  const firstUnpaidTransaction = useMemo(
    () =>
      transactions.find(
        (item) =>
          item.sisaTagihan > 0 && item.statusTransaksi !== "DIBATALKAN",
      )?.idTransaksi ?? null,
    [transactions],
  );
  const latestTransactionId = transactions[0]?.idTransaksi ?? null;

  function transactionActions(transaction: CustomerTransaction): RowAction[] {
    const actions: RowAction[] = [];
    if (
      bisaLihatPoin &&
      loyalty &&
      transaction.sisaTagihan > 0 &&
      transaction.statusTransaksi !== "DIBATALKAN"
    ) {
      actions.push({
        key: "redeem",
        label: "Tukar Poin",
        onSelect: () => setRedeemTarget({ transactionId: transaction.idTransaksi }),
      });
    }
    if (whatsappFitur) {
      actions.push({
        key: "whatsapp",
        label: "Kirim Pengingat",
        onSelect: () =>
          setWhatsappTarget({ transactionId: transaction.idTransaksi }),
      });
    }
    return actions;
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title={customer?.nama ?? "Detail Pelanggan"}
        leading={
          <button
            type="button"
            className={styles.backButton}
            aria-label="Kembali"
            onClick={() => router.push("/pelanggan")}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m15 6-6 6 6 6" />
            </svg>
          </button>
        }
        action={status === "ready" && customer && !customerLoading && !customerError && !notFound ? (
        <div className={styles.detailActions}>
          {bisaTopUp ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setTopUpOpen(true)}
            >
              Isi Saldo
            </button>
          ) : null}
          {bisaLihatPoin ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!loyalty}
              onClick={() =>
                setRedeemTarget({
                  transactionId: firstUnpaidTransaction,
                })
              }
            >
              Tukar Poin
            </button>
          ) : null}
          {whatsappFitur ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() =>
                setWhatsappTarget({
                  transactionId: latestTransactionId,
                })
              }
            >
              Kirim Pengingat
            </button>
          ) : null}
        </div>
        ) : undefined}
      />

      {status === "loading" ? (
        <section className={styles.panel}>
          <div className={styles.stateBlock}>
            <p className={styles.stateText}>Memuat halaman pelanggan...</p>
          </div>
        </section>
      ) : status === "denied" ? (
        <EmptyCard>
          <p>{NO_ACCESS_MESSAGE}</p>
        </EmptyCard>
      ) : status === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>
              {statusMessage || MENU_ERROR_FALLBACK}
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Coba lagi
            </button>
          </div>
        </EmptyCard>
      ) : customerLoading ? (
        <>
          <section className={styles.panel}>
            <div className={styles.stateBlock}>
              <p className={styles.stateText}>Memuat data pelanggan...</p>
            </div>
          </section>
        </>
      ) : customerError ? (
        <>
          <EmptyCard>
            <div className={styles.stateBlock}>
              <p className={styles.errorText}>{customerError}</p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void loadCustomer()}
              >
                Coba lagi
              </button>
            </div>
          </EmptyCard>
        </>
      ) : notFound || !customer ? (
        <>
          <EmptyCard>
            <p>Pelanggan tidak ditemukan.</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => router.push("/pelanggan")}
            >
              Kembali ke daftar pelanggan
            </button>
          </EmptyCard>
        </>
      ) : (
        <>

          <div className={styles.detailTopGrid}>
            <section className={`${styles.panel} ${styles.detailCard}`}>
              <div className={styles.detailCardHead}>
                <h2 className={styles.detailCardTitle}>Data Pelanggan</h2>
                {bisaUbahPelanggan ? (
                  <button
                    type="button"
                    className={styles.textButton}
                    onClick={() => setCustomerForm({ customer })}
                  >
                    Sunting
                  </button>
                ) : null}
              </div>
              <dl className={styles.infoGrid}>
                <div className={styles.infoItem}>
                  <dt className={styles.infoLabel}>Telepon</dt>
                  <dd className={styles.infoValue}>
                    {customer.nomorTelepon || "-"}
                  </dd>
                </div>
                <div className={styles.infoItem}>
                  <dt className={styles.infoLabel}>Alamat</dt>
                  <dd className={styles.infoValue}>
                    {customer.alamatUtama || customer.alamat || "-"}
                  </dd>
                </div>
                <div className={styles.infoItem}>
                  <dt className={styles.infoLabel}>Poin Loyalitas</dt>
                  <dd className={styles.infoValue}>
                    {bisaLihatPoin
                      ? loyalty
                        ? `${formatNumber(loyalty.saldoPoin)} poin`
                        : "…"
                      : "-"}
                  </dd>
                </div>
                <div className={styles.infoItem}>
                  <dt className={styles.infoLabel}>Terdaftar</dt>
                  <dd className={styles.infoValue}>
                    {formatDate(customer.tanggalDaftar)}
                  </dd>
                </div>
                {customer.catatan ? (
                  <div className={`${styles.infoItem} ${styles.infoWide}`}>
                    <dt className={styles.infoLabel}>Catatan</dt>
                    <dd className={styles.infoValue}>{customer.catatan}</dd>
                  </div>
                ) : null}
              </dl>
            </section>

            <section className={`${styles.panel} ${styles.detailCard}`}>
              <div className={styles.detailCardHead}>
                <h2 className={styles.detailCardTitle}>Paket Langganan</h2>
              </div>
              {!bisaLihatPaket ? (
                <p className={styles.sectionHint}>
                  Fitur paket langganan tidak aktif atau tidak dapat diakses
                  peran ini.
                </p>
              ) : subscriptionLoading ? (
                <p className={styles.sectionHint}>Memuat paket langganan...</p>
              ) : subscriptionError ? (
                <div className={styles.stateBlock}>
                  <p className={styles.errorText}>{subscriptionError}</p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void loadSubscription(bisaTopUp)}
                  >
                    Coba lagi
                  </button>
                </div>
              ) : subscription && activeSaldo.length > 0 ? (
                <>
                  <p className={styles.packageName}>
                    {namaPaketAktif || "Paket aktif"}
                  </p>
                  <p className={styles.bigSaldo}>
                    {formatRupiahTight(subscription.totalSisaSaldo)}
                  </p>
                  <p className={styles.packageMeta}>
                    Sisa kuota {formatWeightKg(subscription.totalSisaKuotaKg)}
                  </p>
                  <p className={styles.packageMeta}>
                    Berlaku sampai{" "}
                    {berlakuSampai ? formatDate(berlakuSampai) : "-"}
                  </p>
                </>
              ) : (
                <p className={styles.sectionHint}>
                  Pelanggan ini belum memiliki paket langganan aktif.
                </p>
              )}
              {packagesError ? (
                <p className={styles.sectionHint}>{packagesError}</p>
              ) : null}
            </section>
          </div>

          <section className={`${styles.panel} ${styles.detailCard}`}>
            <div className={styles.detailCardHead}>
              <h2 className={styles.detailCardTitle}>Riwayat Transaksi</h2>
            </div>
            {transactionsLoading && transactions.length === 0 ? (
              <p className={styles.sectionHint}>Memuat riwayat transaksi...</p>
            ) : transactionsError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{transactionsError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadTransactions()}
                >
                  Coba lagi
                </button>
              </div>
            ) : transactions.length === 0 ? (
              <p className={styles.sectionHint}>Belum ada transaksi.</p>
            ) : (
              <>
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Riwayat transaksi pelanggan">
                  <thead>
                    <tr>
                      <th>Tanggal</th>
                      <th>Nota</th>
                      <th>Layanan</th>
                      <th>Proses</th>
                      <th>Pembayaran</th>
                      <th>Total</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {txHistoryPage.pageItems.map((item) => (
                      <tr key={item.idTransaksi}>
                        <td data-label="Tanggal" className={styles.cell}>
                          {formatDateTime(item.tanggalMasuk)}
                        </td>
                        <td className={styles.nameCell}>{item.nomorNota}</td>
                        <td data-label="Layanan" className={styles.cell}>
                          {item.namaLayanan || "-"}
                          {item.totalKg ? (
                            <span className={styles.cellSub}>
                              {formatWeightKg(item.totalKg)}
                            </span>
                          ) : null}
                        </td>
                        <td data-label="Proses" className={styles.cell}>
                          <span className={transactionStatusBadge(item.statusTransaksi)}>
                            {transactionStatusLabel(item.statusTransaksi)}
                          </span>
                        </td>
                        <td data-label="Pembayaran" className={styles.cell}>
                          <span className={paymentStatusBadge(item.statusPembayaran)}>
                            {paymentStatusLabel(item.statusPembayaran)}
                          </span>
                        </td>
                        <td
                          data-label="Total"
                          className={`${styles.cell} ${styles.moneyCell}`}
                        >
                          {formatRupiahTight(item.totalHarga)}
                          {item.sisaTagihan > 0 ? (
                            <span className={styles.cellSub}>
                              Sisa {formatRupiahTight(item.sisaTagihan)}
                            </span>
                          ) : null}
                        </td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu
                            actions={transactionActions(item)}
                            label={`Aksi transaksi ${item.nomorNota}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={txHistoryPage.page} totalPages={txHistoryPage.totalPages} total={txHistoryPage.total} start={txHistoryPage.start} end={txHistoryPage.end} onPageChange={txHistoryPage.setPage} />
              </>
            )}
          </section>

          {bisaLihatPaket ? (
            <section className={`${styles.panel} ${styles.detailCard}`}>
              <div className={styles.detailCardHead}>
                <h2 className={styles.detailCardTitle}>Saldo dan Mutasi</h2>
              </div>
              {subscriptionLoading && !subscription ? (
                <p className={styles.sectionHint}>Memuat saldo...</p>
              ) : subscriptionError ? (
                <div className={styles.stateBlock}>
                  <p className={styles.errorText}>{subscriptionError}</p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void loadSubscription(bisaTopUp)}
                  >
                    Coba lagi
                  </button>
                </div>
              ) : !subscription || subscription.data.length === 0 ? (
                <p className={styles.sectionHint}>Belum ada saldo pelanggan.</p>
              ) : (
                <>
                  <div className={styles.tableWrap}>
                    <table className={styles.table} aria-label="Saldo pelanggan">
                      <thead>
                        <tr>
                          <th>Paket</th>
                          <th>Sisa Kuota</th>
                          <th>Sisa Saldo</th>
                          <th>Mulai</th>
                          <th>Berakhir</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {subscription.data.map((item) => (
                          <tr key={item.idSaldo}>
                            <td className={styles.nameCell}>{item.namaPaket}</td>
                            <td data-label="Sisa Kuota" className={styles.cell}>
                              {formatWeightKg(item.sisaKuotaKg)}
                            </td>
                            <td data-label="Sisa Saldo" className={styles.cell}>
                              {formatRupiahTight(item.sisaSaldo)}
                            </td>
                            <td data-label="Mulai" className={styles.cell}>
                              {formatDate(item.tanggalMulai)}
                            </td>
                            <td data-label="Berakhir" className={styles.cell}>
                              {formatDate(item.tanggalBerakhir)}
                            </td>
                            <td data-label="Status" className={styles.cell}>
                              <span
                                className={`badge ${item.masihBerlaku ? "badge-green" : "badge-gray"}`}
                              >
                                {item.masihBerlaku ? "Berlaku" : "Kedaluwarsa"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className={`${styles.detailCardHead} ${styles.detailSubhead}`}>
                    <h3 className={styles.detailCardTitle}>Mutasi Saldo</h3>
                  </div>
                  {subscription.mutasi.length === 0 ? (
                    <p className={styles.sectionHint}>Belum ada mutasi saldo.</p>
                  ) : (
                    <>
                      <div className={styles.tableWrap}>
                        <table className={styles.table} aria-label="Mutasi saldo pelanggan">
                          <thead>
                            <tr>
                              <th>Waktu</th>
                              <th>Jenis</th>
                              <th>Saldo</th>
                              <th>Kuota</th>
                              <th>Keterangan</th>
                              <th>Metode</th>
                              <th>Jumlah Bayar</th>
                              <th>Oleh</th>
                            </tr>
                          </thead>
                          <tbody>
                            {mutationPage.pageItems.map((item) => (
                              <tr key={item.idMutasi}>
                                <td data-label="Waktu" className={styles.cell}>
                                  {formatDateTime(item.dibuatPada)}
                                </td>
                                <td data-label="Jenis" className={styles.cell}>
                                  <span className={`badge ${item.jenis === "PEMBELIAN" ? "badge-green" : item.jenis === "PEMOTONGAN" ? "badge-amber" : "badge-gray"}`}>
                                    {mutasiJenisLabel(item.jenis)}
                                  </span>
                                </td>
                                <td data-label="Saldo" className={styles.cell}>
                                  {signedRupiah(item.perubahanSaldo)}
                                </td>
                                <td data-label="Kuota" className={styles.cell}>
                                  {signedWeight(item.perubahanKuotaKg)}
                                </td>
                                <td data-label="Keterangan" className={styles.cell}>
                                  {item.keterangan || "-"}
                                </td>
                                <td data-label="Metode" className={styles.cell}>
                                  {metodeLabel(item.metodePembayaran)}
                                </td>
                                <td data-label="Jumlah Bayar" className={styles.cell}>
                                  {item.jumlahBayar > 0
                                    ? formatRupiahTight(item.jumlahBayar)
                                    : "-"}
                                </td>
                                <td data-label="Oleh" className={styles.cell}>
                                  {item.namaPegawai || "-"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
              <Pagination page={mutationPage.page} totalPages={mutationPage.totalPages} total={mutationPage.total} start={mutationPage.start} end={mutationPage.end} onPageChange={mutationPage.setPage} />
                    </>
                  )}
                </>
              )}
            </section>
          ) : null}

          {bisaLihatPoin ? (
            <section className={`${styles.panel} ${styles.detailCard}`}>
              <div className={styles.detailCardHead}>
                <h2 className={styles.detailCardTitle}>Poin Loyalitas</h2>
              </div>
              {loyaltyLoading && !loyalty ? (
                <p className={styles.sectionHint}>Memuat poin...</p>
              ) : loyaltyError ? (
                <div className={styles.stateBlock}>
                  <p className={styles.errorText}>{loyaltyError}</p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void loadLoyalty()}
                  >
                    Coba lagi
                  </button>
                </div>
              ) : !loyalty ? (
                <p className={styles.sectionHint}>Belum ada data poin.</p>
              ) : (
                <>
                  <div className={styles.statGrid}>
                    <div className={styles.statItem}>
                      <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="star" size={17} /></span><span className={styles.statLabel}>Saldo Poin</span></span>
                      <span className={styles.statValue}>
                        {formatNumber(loyalty.saldoPoin)}
                      </span>
                    </div>
                    <div className={styles.statItem}>
                      <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="coins" size={17} /></span><span className={styles.statLabel}>Nilai Tukar</span></span>
                      <span className={styles.statValue}>
                        {formatRupiahTight(loyalty.nilaiTukar)}
                      </span>
                    </div>
                    <div className={styles.statItem}>
                      <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="star" size={17} /></span><span className={styles.statLabel}>Total Perolehan</span></span>
                      <span className={styles.statValue}>
                        {formatNumber(loyalty.totalPerolehan)}
                      </span>
                    </div>
                    <div className={styles.statItem}>
                      <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="gift" size={17} /></span><span className={styles.statLabel}>Total Penukaran</span></span>
                      <span className={styles.statValue}>
                        {formatNumber(loyalty.totalPenukaran)}
                      </span>
                    </div>
                  </div>

                  {loyalty.riwayat.length === 0 ? (
                    <p className={styles.sectionHint}>Belum ada riwayat poin.</p>
                  ) : (
                    <>
                    <div className={styles.tableWrap}>
                      <table className={styles.table} aria-label="Riwayat poin pelanggan">
                        <thead>
                          <tr>
                            <th>Tanggal</th>
                            <th>Jenis</th>
                            <th>Poin</th>
                            <th>Nota</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pointPage.pageItems.map((item) => (
                            <tr key={item.idPoin}>
                              <td data-label="Tanggal" className={styles.cell}>
                                {formatDate(item.tanggal)}
                              </td>
                              <td data-label="Jenis" className={styles.cell}>
                                <span className={`badge ${item.jenis === "PENUKARAN" ? "badge-amber" : "badge-green"}`}>
                                  {item.jenis === "PENUKARAN" ? "Penukaran" : "Perolehan"}
                                </span>
                              </td>
                              <td data-label="Poin" className={styles.cell}>
                                {item.poinBertanda >= 0 ? "+" : "-"}
                                {formatNumber(Math.abs(item.jumlahPoin))}
                              </td>
                              <td data-label="Nota" className={styles.cell}>
                                {item.nomorNota || "-"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
              <Pagination page={pointPage.page} totalPages={pointPage.totalPages} total={pointPage.total} start={pointPage.start} end={pointPage.end} onPageChange={pointPage.setPage} />
                    </>
                  )}
                </>
              )}
            </section>
          ) : null}

          {antarJemput ? (
            <AddressSection
              customerId={customer.idPelanggan}
              canCreate={permissions?.bisaBuat ?? false}
              canUpdate={permissions?.bisaUbah ?? false}
              canDelete={permissions?.bisaHapus ?? false}
              onUnauthorized={redirectToLogin}
              onChanged={() => void loadCustomer()}
            />
          ) : null}
        </>
      )}

      {notice ? (
        <div
          className="toast"
          style={{ zIndex: 300 }}
          role="status"
          aria-live="polite"
        >
          {notice}
        </div>
      ) : null}

      {customerForm ? (
        <CustomerFormDialog
          customer={customerForm.customer}
          antarJemput={antarJemput}
          onClose={() => setCustomerForm(null)}
          onSaved={(updated) => {
            setCustomerForm(null);
            setCustomer(updated);
            setNotice("Data pelanggan diperbarui.");
          }}
          onUnauthorized={redirectToLogin}
        />
      ) : null}

      {topUpOpen && customer ? (
        <TopUpDialog
          customer={customer}
          packages={packages}
          paymentMethods={paymentMethods}
          onClose={() => setTopUpOpen(false)}
          onSaved={() => {
            setTopUpOpen(false);
            setNotice("Top up berhasil.");
            void loadSubscription(bisaTopUp);
          }}
          onUnauthorized={redirectToLogin}
        />
      ) : null}

      {redeemTarget && customer && loyalty ? (
        <RedeemPointsDialog
          customer={customer}
          transactions={transactions}
          saldoPoin={loyalty.saldoPoin}
          nilaiTukar={loyalty.nilaiTukar}
          initialTransactionId={redeemTarget.transactionId}
          onClose={() => setRedeemTarget(null)}
          onSaved={() => {
            setRedeemTarget(null);
            setNotice("Poin berhasil ditukar.");
            void loadLoyalty();
            void loadTransactions();
          }}
          onUnauthorized={redirectToLogin}
        />
      ) : null}

      {whatsappTarget && customer ? (
        <WhatsAppReminderDialog
          customer={customer}
          transactions={transactions}
          initialTransactionId={whatsappTarget.transactionId}
          onClose={() => setWhatsappTarget(null)}
          onSent={() => {
            setWhatsappTarget(null);
            setNotice("Pengingat ditandai terkirim.");
          }}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
