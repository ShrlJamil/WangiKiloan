"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Dropdown from "../../../../components/Dropdown";
import NewAddressFields from "./NewAddressFields";
import Dialog from "./Dialog";
import {
  formatRupiahTight,
  jakartaDayKey,
  jakartaTime,
  jakartaToday,
} from "./format";
import type { Address, Delivery, PegawaiOption, Transaction } from "./types";
import styles from "../antarjemput.module.css";

type ScheduleFormDialogProps = {
  delivery: Delivery | null;
  transactions: Transaction[];
  transactionsError: string;
  couriers: PegawaiOption[];
  canCreateAddress: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onUnauthorized: () => void;
};

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

export default function ScheduleFormDialog({
  delivery,
  transactions,
  transactionsError,
  couriers,
  canCreateAddress,
  onClose,
  onSaved,
  onUnauthorized,
}: ScheduleFormDialogProps) {
  const editing = delivery !== null;
  const [transaksiId, setTransaksiId] = useState(
    delivery ? String(delivery.idTransaksi) : "",
  );
  const [jenis, setJenis] = useState(delivery?.jenis ?? "PENJEMPUTAN");
  const [tanggal, setTanggal] = useState(
    delivery ? jakartaDayKey(delivery.waktuJadwal) : jakartaToday(),
  );
  const [jam, setJam] = useState(
    delivery ? jakartaTime(delivery.waktuJadwal) : "",
  );
  const [kurirId, setKurirId] = useState(
    delivery?.kurirId ? String(delivery.kurirId) : "",
  );
  const [ongkos, setOngkos] = useState(delivery ? String(delivery.ongkos) : "0");
  const [alamatId, setAlamatId] = useState(
    delivery?.alamatId
      ? String(delivery.alamatId)
      : delivery && (delivery.alamatTujuan || delivery.alamat)
        ? "MANUAL"
        : "",
  );
  const [alamatManual, setAlamatManual] = useState(
    delivery && !delivery.alamatId ? delivery.alamatTujuan || delivery.alamat : "",
  );
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [addressesError, setAddressesError] = useState("");
  const [alamatReloadKey, setAlamatReloadKey] = useState(0);
  const [showAlamatBaru, setShowAlamatBaru] = useState(false);
  const [alamatNotice, setAlamatNotice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const addressSeqRef = useRef(0);

  const transaksiTerpilih = useMemo(
    () => transactions.find((item) => String(item.idTransaksi) === transaksiId) ?? null,
    [transactions, transaksiId],
  );
  const customerId = delivery
    ? delivery.idPelanggan
    : transaksiTerpilih?.idPelanggan ?? null;

  const transaksiOptions = useMemo(
    () => [
      { value: "", label: "Pilih transaksi" },
      ...transactions
        .filter(
          (item) =>
            item.statusTransaksi !== "DIBATALKAN" &&
            item.statusTransaksi !== "SUDAH_DIAMBIL",
        )
        .map((item) => ({
          value: String(item.idTransaksi),
          label: `${item.nomorNota} - ${item.namaPelanggan}`,
        })),
    ],
    [transactions],
  );

  const kurirOptions = [
    { value: "", label: "Pilih kurir" },
    ...couriers.map((item) => ({
      value: String(item.idPegawai),
      label: item.jabatan ? `${item.nama} - ${item.jabatan}` : item.nama,
    })),
  ];

  useEffect(() => {
    if (!customerId) {
      setAddresses([]);
      return;
    }
    const seq = ++addressSeqRef.current;
    let cancelled = false;
    async function load() {
      setAddressesLoading(true);
      setAddressesError("");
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
        if (cancelled || addressSeqRef.current !== seq) return;
        if (!response.ok) {
          setAddressesError(payload.pesan || "Alamat pelanggan belum bisa dimuat.");
          return;
        }
        setAddresses(Array.isArray(payload.data) ? payload.data : []);
      } catch {
        if (cancelled || addressSeqRef.current !== seq) return;
        setAddressesError("Server belum bisa dihubungi. Coba lagi.");
      } finally {
        if (!cancelled && addressSeqRef.current === seq) setAddressesLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [customerId, onUnauthorized, alamatReloadKey]);

  const alamatOptions = [
    { value: "", label: "Pilih alamat pelanggan" },
    ...addresses.map((address) => ({
      value: String(address.idAlamat),
      label: `${address.label}${address.utama ? " (Utama)" : ""}`,
    })),
    { value: "MANUAL", label: "Tulis alamat manual" },
  ];

  const alamatTerpilih = addresses.find(
    (address) => String(address.idAlamat) === alamatId,
  );
  const manualMode =
    customerId !== null &&
    (alamatId === "MANUAL" || (addresses.length === 0 && alamatId === ""));

  const handleAlamatSaved = useCallback(
    (address: Address) => {
      setAlamatId(String(address.idAlamat));
      setAlamatManual("");
      setShowAlamatBaru(false);
      setAlamatNotice("Alamat baru tersimpan dan dipilih.");
      setAlamatReloadKey((key) => key + 1);
    },
    [],
  );

  async function submit() {
    if (!editing && !transaksiId) {
      setError("Pilih transaksi lebih dulu.");
      return;
    }
    if (!tanggal || !jam) {
      setError("Tanggal dan jam jadwal wajib diisi.");
      return;
    }
    const alamatKirim = alamatTerpilih
      ? alamatTerpilih.teksLengkap || alamatTerpilih.wilayah
      : alamatManual.trim();
    if (!alamatKirim) {
      setError("Pilih alamat pelanggan atau tulis alamat manual.");
      return;
    }
    if (couriers.length > 0 && !kurirId) {
      setError("Kurir wajib dipilih.");
      return;
    }
    const ongkosNilai = Number(ongkos || "0");
    if (!Number.isFinite(ongkosNilai) || ongkosNilai < 0) {
      setError("Ongkos harus angka 0 atau lebih.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        jenis,
        alamat: alamatKirim,
        waktuJadwal: `${tanggal}T${jam}:00+07:00`,
        ongkos: ongkosNilai,
      };
      if (alamatTerpilih) body.alamatId = alamatTerpilih.idAlamat;
      else if (editing) body.alamatId = 0;
      if (kurirId) body.kurirId = Number(kurirId);
      else if (editing) body.kurirId = 0;
      const response = await fetch(
        editing
          ? `/api/proxy/deliveries/${delivery.idJadwal}`
          : `/api/proxy/transactions/${transaksiId}/delivery`,
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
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
        setError(payload.pesan || "Jadwal belum bisa disimpan.");
        return;
      }
      onSaved(
        editing ? "Jadwal berhasil disimpan" : "Jadwal berhasil dibuat",
      );
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={editing ? "Sunting Jadwal" : "Buat Jadwal"}
      onClose={onClose}
      dismissible={!saving}
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={saving}
          >
            Batal
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void submit()}
            disabled={saving}
            aria-busy={saving}
          >
            {saving ? "Menyimpan..." : "Simpan Jadwal"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        {editing ? (
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Transaksi</span>
            <input
              className={styles.input}
              value={`${delivery.nomorNota} - ${delivery.namaPelanggan}`}
              readOnly
            />
          </label>
        ) : (
          <div className={styles.fieldGroup}>
            <Dropdown
              label="Transaksi"
              value={transaksiId}
              options={transaksiOptions}
              onSelect={(value) => {
                setTransaksiId(value);
                setAlamatId("");
                setAlamatManual("");
                setShowAlamatBaru(false);
                setAlamatNotice("");
              }}
            />
            {transactionsError ? (
              <span className={styles.formHint}>{transactionsError}</span>
            ) : null}
          </div>
        )}

        <div className={styles.fieldRow}>
          <div className={styles.fieldGroup}>
            <Dropdown
              label="Jenis"
              value={jenis}
              options={[
                { value: "PENJEMPUTAN", label: "Penjemputan" },
                { value: "PENGANTARAN", label: "Pengantaran" },
              ]}
              onSelect={setJenis}
            />
          </div>
          <div className={styles.fieldGroup}>
            <Dropdown
              label="Kurir"
              value={kurirId}
              options={kurirOptions}
              onSelect={setKurirId}
            />
            {couriers.length === 0 ? (
              <span className={styles.formHint}>
                Belum ada data kurir yang bisa dipilih.
              </span>
            ) : null}
          </div>
        </div>

        <div className={styles.fieldGroup}>
          <Dropdown
            label="Alamat Pelanggan"
            value={alamatId}
            options={alamatOptions}
            onSelect={(value) => {
              setAlamatId(value);
              setAlamatNotice("");
            }}
          />
          {addressesLoading ? (
            <span className={styles.formHint}>Memuat alamat...</span>
          ) : addressesError ? (
            <span className={styles.formError}>{addressesError}</span>
          ) : alamatTerpilih ? (
            <p className={styles.alamatPreview}>
              {alamatTerpilih.teksLengkap || alamatTerpilih.wilayah}
            </p>
          ) : customerId && addresses.length === 0 ? (
            <span className={styles.formHint}>
              Pelanggan ini belum punya alamat tersimpan. Tulis alamat manual
              atau tambahkan alamat baru.
            </span>
          ) : null}
          {manualMode ? (
            <textarea
              className={styles.textarea}
              value={alamatManual}
              onChange={(event) => setAlamatManual(event.target.value)}
              placeholder="Jalan, kampung, RT/RW, patokan alamat"
              aria-label="Alamat manual"
            />
          ) : null}
          {alamatNotice ? (
            <span className={styles.successText}>{alamatNotice}</span>
          ) : null}
          {canCreateAddress && customerId && !showAlamatBaru ? (
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => setShowAlamatBaru(true)}
            >
              Tambah alamat baru
            </button>
          ) : null}
          {showAlamatBaru && customerId ? (
            <NewAddressFields
              customerId={customerId}
              onSaved={handleAlamatSaved}
              onCancel={() => setShowAlamatBaru(false)}
              onUnauthorized={onUnauthorized}
            />
          ) : null}
        </div>

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Tanggal <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              type="date"
              value={tanggal}
              onChange={(event) => setTanggal(event.target.value)}
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Jam <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              type="time"
              value={jam}
              onChange={(event) => setJam(event.target.value)}
            />
          </label>
        </div>

        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>
            Ongkos <span className={styles.requiredMark}>*</span>
          </span>
          <input
            className={styles.input}
            value={ongkos ? formatRupiahTight(Number(ongkos)) : ""}
            onChange={(event) => setOngkos(digitsOnly(event.target.value))}
            placeholder="Rp0"
            inputMode="numeric"
          />
          <span className={styles.formHint}>
            Ongkos diisi manual per jadwal, belum ada zona otomatis.
          </span>
        </label>

        {error ? (
          <p className={styles.formError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
