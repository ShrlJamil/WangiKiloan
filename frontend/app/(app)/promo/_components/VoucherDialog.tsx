"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Dropdown from "../../../../components/Dropdown";
import DatePicker from "../../../../components/DatePicker";
import Dialog from "./Dialog";
import { todayJakarta } from "./format";
import type { Promo } from "./types";
import styles from "../promo.module.css";

type VoucherErrors = {
  kodeVoucher?: string;
  promoId?: string;
  kuota?: string;
  tanggalMulai?: string;
  tanggalBerakhir?: string;
};

export default function VoucherDialog({
  promos,
  onClose,
  onSaved,
}: {
  promos: Promo[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const baseId = useId();
  const codeRef = useRef<HTMLInputElement>(null);
  const noActivePromo = promos.length === 0;

  const [kodeVoucher, setKodeVoucher] = useState("");
  const [promoId, setPromoId] = useState("");
  const [kuota, setKuota] = useState("");
  const [tanggalMulai, setTanggalMulai] = useState(todayJakarta());
  const [tanggalBerakhir, setTanggalBerakhir] = useState("");
  const [errors, setErrors] = useState<VoucherErrors>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const promoOptions = noActivePromo
    ? [{ value: "", label: "Belum ada promo aktif." }]
    : [
        { value: "", label: "Pilih promo" },
        ...promos.map((promo) => ({
          value: String(promo.idPromo),
          label: promo.namaPromo,
        })),
      ];

  function validate(): VoucherErrors {
    const next: VoucherErrors = {};
    const kode = kodeVoucher.trim().replace(/\s+/g, "");
    if (!kode) next.kodeVoucher = "Kode voucher wajib diisi.";
    if (!promoId) next.promoId = "Promo wajib dipilih.";
    const jumlah = Number(kuota);
    if (!kuota.trim() || !Number.isInteger(jumlah) || jumlah < 1) {
      next.kuota = "Kuota harus bilangan bulat 1 atau lebih.";
    }
    if (!tanggalMulai) next.tanggalMulai = "Tanggal mulai wajib diisi.";
    if (!tanggalBerakhir) {
      next.tanggalBerakhir = "Tanggal berakhir wajib diisi.";
    } else if (tanggalMulai && tanggalBerakhir < tanggalMulai) {
      next.tanggalBerakhir =
        "Tanggal berakhir tidak boleh sebelum tanggal mulai.";
    }
    return next;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || noActivePromo) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    setServerError("");
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    const kode = kodeVoucher.trim().toUpperCase().replace(/\s+/g, "");
    // Kontrak voucher saat ini hanya menyimpan kode, promo, dan status
    // aktif. Kuota dan tanggal dimiliki promo, bukan voucher.
    try {
      const response = await fetch(`/api/proxy/promotions/${Number(promoId)}/vouchers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          promoId: Number(promoId),
          kodeVoucher: kode,
          statusAktif: true,
        }),
      });
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setServerError(payload.pesan || "Voucher gagal dibuat.");
        setSaving(false);
        return;
      }
      onSaved("Voucher berhasil dibuat.");
    } catch {
      setServerError("Voucher gagal dibuat. Coba lagi.");
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Buat Voucher"
      onClose={onClose}
      dismissible={!saving}
      initialFocusRef={codeRef}
      footer={
        <>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onClose}
            disabled={saving}
          >
            Batal
          </button>
          <button
            type="submit"
            form={`${baseId}-form`}
            className={styles.primaryButton}
            disabled={saving || noActivePromo}
          >
            {saving ? "Membuat..." : "Buat Voucher"}
          </button>
        </>
      }
    >
      <form
        id={`${baseId}-form`}
        className={styles.dialogForm}
        onSubmit={handleSubmit}
        noValidate
      >
        <div className={styles.formGrid}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel} htmlFor={`${baseId}-kode`}>
              Kode Voucher <span aria-hidden="true">*</span>
            </label>
            <input
              ref={codeRef}
              id={`${baseId}-kode`}
              className={styles.input}
              value={kodeVoucher}
              onChange={(event) => setKodeVoucher(event.target.value)}
              aria-invalid={Boolean(errors.kodeVoucher)}
              aria-describedby={
                errors.kodeVoucher ? `${baseId}-kode-error` : undefined
              }
            />
            {errors.kodeVoucher ? (
              <p id={`${baseId}-kode-error`} className={styles.fieldError}>
                {errors.kodeVoucher}
              </p>
            ) : null}
          </div>

          <div className={styles.fieldGroup}>
            <Dropdown
              label="Promo *"
              value={promoId}
              options={promoOptions}
              onSelect={setPromoId}
            />
            {errors.promoId ? (
              <p className={styles.fieldError}>{errors.promoId}</p>
            ) : null}
          </div>

          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel} htmlFor={`${baseId}-kuota`}>
              Kuota <span aria-hidden="true">*</span>
            </label>
            <input
              id={`${baseId}-kuota`}
              className={styles.input}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={kuota}
              onChange={(event) => setKuota(event.target.value)}
              aria-invalid={Boolean(errors.kuota)}
              aria-describedby={
                errors.kuota ? `${baseId}-kuota-error` : undefined
              }
            />
            {errors.kuota ? (
              <p id={`${baseId}-kuota-error`} className={styles.fieldError}>
                {errors.kuota}
              </p>
            ) : null}
          </div>

          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel} htmlFor={`${baseId}-mulai`}>
              Tanggal Mulai <span aria-hidden="true">*</span>
            </label>
            <DatePicker
              id={`${baseId}-mulai`}
              className={styles.input}
              value={tanggalMulai}
              max={tanggalBerakhir || undefined}
              onChange={setTanggalMulai}
              required
              ariaInvalid={Boolean(errors.tanggalMulai)}
              ariaDescribedBy={
                errors.tanggalMulai ? `${baseId}-mulai-error` : undefined
              }
            />
            {errors.tanggalMulai ? (
              <p id={`${baseId}-mulai-error`} className={styles.fieldError}>
                {errors.tanggalMulai}
              </p>
            ) : null}
          </div>

          <div className={`${styles.fieldGroup} ${styles.halfWidth}`}>
            <label className={styles.fieldLabel} htmlFor={`${baseId}-akhir`}>
              Tanggal Berakhir <span aria-hidden="true">*</span>
            </label>
            <DatePicker
              id={`${baseId}-akhir`}
              className={styles.input}
              value={tanggalBerakhir}
              min={tanggalMulai || undefined}
              onChange={setTanggalBerakhir}
              required
              ariaInvalid={Boolean(errors.tanggalBerakhir)}
              ariaDescribedBy={
                errors.tanggalBerakhir
                  ? `${baseId}-akhir-error`
                  : undefined
              }
            />
            {errors.tanggalBerakhir ? (
              <p id={`${baseId}-akhir-error`} className={styles.fieldError}>
                {errors.tanggalBerakhir}
              </p>
            ) : null}
          </div>
        </div>

        {serverError ? (
          <p role="alert" className={styles.serverError}>
            {serverError}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
