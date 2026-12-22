"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AddressFormDialog from "../../_components/AddressFormDialog";
import Dialog from "../../_components/Dialog";
import RowActionsMenu, { type RowAction } from "../../_components/RowActionsMenu";
import type { Address } from "../../_components/types";
import styles from "../../pelanggan.module.css";

type AddressSectionProps = {
  customerId: number;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onUnauthorized: () => void;
  onChanged: () => void;
};

export default function AddressSection({
  customerId,
  canCreate,
  canUpdate,
  canDelete,
  onUnauthorized,
  onChanged,
}: AddressSectionProps) {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [formTarget, setFormTarget] = useState<{ address: Address | null } | null>(
    null,
  );
  const [confirmTarget, setConfirmTarget] = useState<Address | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const seqRef = useRef(0);

  const loadAddresses = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/proxy/customers/${customerId}/addresses`,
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
      if (seqRef.current !== seq) return;
      if (!response.ok) {
        setError(payload.pesan || "Alamat pelanggan belum bisa dimuat.");
        return;
      }
      setAddresses(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      if (seqRef.current !== seq) return;
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      if (seqRef.current === seq) setLoading(false);
    }
  }, [customerId, onUnauthorized]);

  useEffect(() => {
    void loadAddresses();
  }, [loadAddresses]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function jadikanUtama(address: Address) {
    setBusyId(address.idAlamat);
    setActionError("");
    try {
      const response = await fetch(
        `/api/proxy/customers/${customerId}/addresses/${address.idAlamat}`,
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
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setActionError(payload.pesan || "Alamat utama belum bisa diubah.");
        return;
      }
      setNotice("Alamat utama diperbarui.");
      await loadAddresses();
      onChanged();
    } catch {
      setActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  async function nonaktifkan(address: Address) {
    setBusyId(address.idAlamat);
    setActionError("");
    try {
      const response = await fetch(
        `/api/proxy/customers/${customerId}/addresses/${address.idAlamat}`,
        { method: "DELETE" },
      );
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setActionError(payload.pesan || "Alamat belum bisa dinonaktifkan.");
        return;
      }
      setConfirmTarget(null);
      setNotice("Alamat dinonaktifkan.");
      await loadAddresses();
      onChanged();
    } catch {
      setActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  function addressActions(address: Address): RowAction[] {
    if (busyId === address.idAlamat) return [];
    const actions: RowAction[] = [];
    if (canUpdate) {
      actions.push({
        key: "edit",
        label: "Ubah alamat",
        onSelect: () => setFormTarget({ address }),
      });
      if (!address.utama) {
        actions.push({
          key: "main",
          label: "Jadikan alamat utama",
          onSelect: () => void jadikanUtama(address),
        });
      }
    }
    if (canDelete) {
      actions.push({
        key: "deactivate",
        label: "Nonaktifkan alamat",
        onSelect: () => setConfirmTarget(address),
      });
    }
    return actions;
  }

  return (
    <section className={`${styles.panel} ${styles.detailCard}`} aria-label="Alamat tersimpan">
      <div className={styles.detailCardHead}>
        <div>
          <h2 className={styles.detailCardTitle}>Alamat Tersimpan</h2>
          <p className={styles.sectionHint}>
            Alamat nonaktif tidak dipakai untuk jadwal antar-jemput baru.
          </p>
        </div>
        {canCreate ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setFormTarget({ address: null })}
          >
            Tambah Alamat
          </button>
        ) : null}
      </div>

      {actionError ? (
        <p className={`${styles.errorText} ${styles.cardMessage}`} role="alert">
          {actionError}
        </p>
      ) : null}
      {notice ? (
        <p className={`${styles.successText} ${styles.cardMessage}`} role="status">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <p className={styles.sectionHint}>Memuat alamat...</p>
      ) : error ? (
        <div className={styles.stateBlock}>
          <p className={styles.errorText}>{error}</p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadAddresses()}
          >
            Coba lagi
          </button>
        </div>
      ) : addresses.length === 0 ? (
        <p className={styles.sectionHint}>Belum ada alamat tersimpan.</p>
      ) : (
        <div className={styles.addressList}>
          {addresses.map((address) => (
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

      {formTarget ? (
        <AddressFormDialog
          customerId={customerId}
          address={formTarget.address}
          hasAddresses={addresses.length > 0}
          onClose={() => setFormTarget(null)}
          onSaved={() => {
            setFormTarget(null);
            setNotice("Alamat tersimpan.");
            void loadAddresses();
            onChanged();
          }}
          onUnauthorized={onUnauthorized}
        />
      ) : null}

      {confirmTarget ? (
        <Dialog
          title="Nonaktifkan Alamat"
          onClose={() => setConfirmTarget(null)}
          dismissible={busyId === null}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmTarget(null)}
                disabled={busyId !== null}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void nonaktifkan(confirmTarget)}
                disabled={busyId !== null}
              >
                {busyId !== null ? "Memproses..." : "Nonaktifkan"}
              </button>
            </>
          }
        >
          <p className={styles.confirmText}>
            Alamat {confirmTarget.label} akan dinonaktifkan dan tidak dipakai
            untuk jadwal antar-jemput baru.
          </p>
        </Dialog>
      ) : null}
    </section>
  );
}
