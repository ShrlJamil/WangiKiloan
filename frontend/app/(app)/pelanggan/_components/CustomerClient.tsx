"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import { formatRupiah, formatWeightKg } from "../../../../lib/format";
import CustomerDetailPanel from "./CustomerDetailPanel";
import CustomerFormDialog from "./CustomerFormDialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import type {
  AppConfig,
  Customer,
  MenuItem,
  MenuPermissions,
  PageStatus,
} from "./types";
import styles from "../pelanggan.module.css";

const MENU_CODE = "pelanggan";
const DATA_ERROR_FALLBACK = "Data pelanggan belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";

function formatRupiahTight(value: number): string {
  return formatRupiah(value).replace(/^Rp\s*/, "Rp");
}

function formatNumber(value: number): string {
  return value.toLocaleString("id-ID");
}

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat data pelanggan...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2, 3].map((row) => (
          <span key={row} className={styles.skeletonRow} />
        ))}
      </div>
    </div>
  );
}

export default function CustomerClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Customer | null>(null);
  const [customerForm, setCustomerForm] = useState<{
    customer: Customer | null;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);
  const listSeqRef = useRef(0);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout yang sudah ada supaya
    // middleware tidak memantulkan /login kembali ke halaman aplikasi.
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
      setConfig(null);
      setSelected(null);
      setCustomerForm(null);
      // Jawaban daftar yang masih berjalan tidak boleh menimpa pemuatan baru.
      listSeqRef.current += 1;

      try {
        const [menuResponse, configResponse] = await Promise.all([
          fetch("/api/proxy/menu", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/proxy/config", {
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
        const item = Array.isArray(menuPayload.data)
          ? menuPayload.data.find((entry) => entry.kode === MENU_CODE)
          : undefined;
        if (!item || !item.izin?.bisaBaca) {
          setStatus("denied");
          return;
        }
        setPermissions(item.izin);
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

  const loadCustomers = useCallback(
    async (query: string): Promise<Customer[]> => {
      const seq = ++listSeqRef.current;
      setListLoading(true);
      setListError("");
      try {
        const trimmed = query.trim();
        const url = trimmed
          ? `/api/proxy/customers?q=${encodeURIComponent(trimmed)}`
          : "/api/proxy/customers";
        const response = await fetch(url, { cache: "no-store" });
        if (response.status === 401) {
          redirectToLogin();
          return [];
        }
        const payload = (await response.json().catch(() => ({}))) as {
          data?: Customer[];
          pesan?: string;
        };
        if (listSeqRef.current !== seq) return [];
        if (!response.ok) {
          setListError(payload.pesan || DATA_ERROR_FALLBACK);
          return [];
        }
        const items = Array.isArray(payload.data) ? payload.data : [];
        setCustomers(items);
        return items;
      } catch {
        if (listSeqRef.current !== seq) return [];
        setListError("Server belum bisa dihubungi. Coba lagi.");
        return [];
      } finally {
        if (listSeqRef.current === seq) setListLoading(false);
      }
    },
    [redirectToLogin],
  );

  // Pencarian dikirim ke server (nama atau nomor telepon), ditunda
  // sebentar supaya tidak memanggil API tiap ketukan huruf.
  useEffect(() => {
    if (status !== "ready") return;
    const timer = window.setTimeout(
      () => void loadCustomers(search),
      search.trim() ? 320 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [search, status, loadCustomers]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const refreshSelected = useCallback(async () => {
    const items = await loadCustomers(search);
    setSelected((previous) =>
      previous
        ? items.find((item) => item.idPelanggan === previous.idPelanggan) ?? previous
        : null,
    );
  }, [loadCustomers, search]);

  const showPaket = config?.fiturOpsional?.paketLanggananDanSaldoPelanggan === true;
  const showPoin = config?.fiturOpsional?.programLoyalitas === true;
  const antarJemput = config?.fiturOpsional?.antarJemput === true;
  const canCreate = permissions?.bisaBuat ?? false;

  const searching = search.trim().length > 0;

  const customerActions = useMemo(
    () =>
      (customer: Customer): RowAction[] => {
        const actions: RowAction[] = [
          {
            key: "detail",
            label: "Lihat detail",
            onSelect: () => setSelected(customer),
          },
        ];
        if (permissions?.bisaUbah) {
          actions.push({
            key: "edit",
            label: "Ubah pelanggan",
            onSelect: () => setCustomerForm({ customer }),
          });
        }
        return actions;
      },
    [permissions],
  );

  async function handleCustomerSaved() {
    const wasEditing = customerForm?.customer !== null && customerForm?.customer !== undefined;
    setCustomerForm(null);
    setNotice(wasEditing ? "Data pelanggan diperbarui." : "Pelanggan baru ditambahkan.");
    const items = await loadCustomers(search);
    setSelected((previous) =>
      previous
        ? items.find((item) => item.idPelanggan === previous.idPelanggan) ?? previous
        : null,
    );
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Pelanggan"
        action={
          status === "ready" && canCreate ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setCustomerForm({ customer: null })}
            >
              Pelanggan Baru
            </button>
          ) : undefined
        }
      />

      {status === "loading" ? (
        <section className={styles.panel}>
          <TableSkeleton />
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
      ) : (
        <>
          <div className={styles.toolbar}>
            <label className={`field ${styles.searchField}`}>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari nama atau nomor telepon"
                aria-label="Cari nama atau nomor telepon"
              />
            </label>
            {listLoading && customers.length > 0 ? (
              <span className={styles.loadingHint} role="status">
                Memuat...
              </span>
            ) : null}
          </div>

          {notice ? (
            <p role="status" className={`badge badge-green ${styles.notice}`}>
              {notice}
            </p>
          ) : null}

          <section className={styles.panel} aria-busy={listLoading}>
            {listLoading && customers.length === 0 ? (
              <TableSkeleton />
            ) : listError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{listError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadCustomers(search)}
                >
                  Coba lagi
                </button>
              </div>
            ) : customers.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>
                    {searching
                      ? "Tidak ada pelanggan yang cocok dengan pencarian."
                      : canCreate
                        ? "Belum ada pelanggan. Tambahkan pelanggan pertama lewat tombol Pelanggan Baru."
                        : "Belum ada pelanggan terdaftar."}
                  </p>
                </EmptyCard>
              </div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Daftar pelanggan">
                  <thead>
                    <tr>
                      <th>Nama</th>
                      <th>Telepon</th>
                      <th>Alamat</th>
                      {showPaket ? <th>Paket</th> : null}
                      {showPaket ? <th>Saldo</th> : null}
                      {showPoin ? <th>Poin</th> : null}
                      <th>Pesanan</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((customer) => (
                      <tr key={customer.idPelanggan}>
                        <td className={styles.nameCell}>{customer.nama}</td>
                        <td data-label="Telepon" className={styles.cell}>
                          {customer.nomorTelepon}
                        </td>
                        <td
                          data-label="Alamat"
                          className={`${styles.cell} ${styles.addressCell}`}
                        >
                          {customer.alamatUtama || customer.alamat || "-"}
                        </td>
                        {showPaket ? (
                          <td data-label="Paket" className={styles.cell}>
                            {customer.namaPaketAktif || "-"}
                            {customer.sisaKuotaKg > 0 ? (
                              <span className={styles.cellSub}>
                                Kuota {formatWeightKg(customer.sisaKuotaKg)}
                              </span>
                            ) : null}
                          </td>
                        ) : null}
                        {showPaket ? (
                          <td
                            data-label="Saldo"
                            className={`${styles.cell} ${styles.moneyCell}`}
                          >
                            {formatRupiahTight(customer.sisaSaldo)}
                          </td>
                        ) : null}
                        {showPoin ? (
                          <td
                            data-label="Poin"
                            className={`${styles.cell} ${styles.numberCell}`}
                          >
                            {formatNumber(customer.saldoPoin)}
                          </td>
                        ) : null}
                        <td
                          data-label="Pesanan"
                          className={`${styles.cell} ${styles.numberCell}`}
                        >
                          {formatNumber(customer.jumlahPesanan)}
                        </td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu
                            actions={customerActions(customer)}
                            label={`Aksi untuk pelanggan ${customer.nama}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {selected ? (
            <CustomerDetailPanel
              key={selected.idPelanggan}
              customer={selected}
              permissions={permissions ?? {
                bisaBuat: false,
                bisaBaca: false,
                bisaUbah: false,
                bisaHapus: false,
              }}
              showPaket={showPaket}
              showPoin={showPoin}
              antarJemput={antarJemput}
              onClose={() => setSelected(null)}
              onEdit={() => setCustomerForm({ customer: selected })}
              onCustomerChanged={() => void refreshSelected()}
              onUnauthorized={redirectToLogin}
            />
          ) : null}
        </>
      )}

      {customerForm ? (
        <CustomerFormDialog
          customer={customerForm.customer}
          onClose={() => setCustomerForm(null)}
          onSaved={() => void handleCustomerSaved()}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
