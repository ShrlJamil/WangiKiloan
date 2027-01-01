"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Dropdown from "../../../../components/Dropdown";
import DatePicker from "../../../../components/DatePicker";
import Dialog from "./Dialog";
import { todayJakarta } from "./format";
import type { Promo } from "./types";
import styles from "../promo.module.css";

const JENIS_OPTIONS = [
  { value: "PERSEN", label: "Persen" },
  { value: "NOMINAL", label: "Nominal" },
];

const STATUS_OPTIONS = [
  { value: "true", label: "Aktif" },
  { value: "false", label: "Nonaktif" },
];

type PromoErrors = {
  namaPromo?: string;
  nilaiDiskon?: string;
  minimalTransaksi?: string;
  tanggalMulai?: string;
  tanggalBerakhir?: string;
};

// POST /api/promotions mewajibkan minimal satu kode voucher, sedangkan
// desain modal Tambah Promo tidak punya kolom itu. Kode dibuat otomatis
// dari nama promo supaya form tetap bisa dipakai.
function generateVoucherCode(nama: string): string {
  const base =
    nama
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 12) || "PROMO";
  const suffix = Date.now().toString(36).slice(-4).toUpperCase();
  return `${base}${suffix}`;
}

export default function PromoDialog({
  promo,
  onClose,
  onSaved,
}: {
  promo?: Promo;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const isEdit = Boolean(promo);
  const baseId = useId();
  const nameRef = useRef<HTMLInputElement>(null);

  const [namaPromo, setNamaPromo] = useState(promo?.namaPromo ?? "");
  const [jenisDiskon, setJenisDiskon] = useState(
    promo?.jenisDiskon === "NOMINAL" ? "NOMINAL" : "PERSEN",
  );
  const [nilaiDiskon, setNilaiDiskon] = useState(
    promo ? String(promo.nilaiDiskon) : "",
  );
  const [minimalTransaksi, setMinimalTransaksi] = useState(
    promo ? String(promo.minimalTransaksi) : "",
  );
  const [tanggalMulai, setTanggalMulai] = useState(
    promo?.tanggalMulai ?? todayJakarta(),
  );
  const [tanggalBerakhir, setTanggalBerakhir] = useState(
    promo?.tanggalBerakhir ?? "",
  );
  const [statusAktif, setStatusAktif] = useState(
    promo ? String(promo.statusAktif) : "true",
  );
  const [errors, setErrors] = useState<PromoErrors>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  function validate(): PromoErrors {
    const next: PromoErrors = {};
    if (!namaPromo.trim()) next.namaPromo = "Nama promo wajib diisi.";
    const nilai = Number(nilaiDiskon);
    if (
      !nilaiDiskon.trim() ||
      !Number.isInteger(nilai) ||
      nilai <= 0
    ) {
      next.nilaiDiskon = "Nilai diskon harus bilangan bulat lebih dari 0.";
    } else if (jenisDiskon === "PERSEN" && nilai > 100) {
      next.nilaiDiskon = "Nilai diskon persen tidak boleh lebih dari 100.";
    }
    const minimal = Number(minimalTransaksi);
    if (
      !minimalTransaksi.trim() ||
      !Number.isInteger(minimal) ||
      minimal < 0
    ) {
      next.minimalTransaksi =
        "Minimal transaksi harus bilangan bulat 0 atau lebih.";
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
    if (saving) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    setServerError("");
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    const body: Record<string, unknown> = {
      namaPromo: namaPromo.trim(),
      jenisDiskon,
      nilaiDiskon: Number(nilaiDiskon),
      minimalTransaksi: Number(minimalTransaksi),
      tanggalMulai,
      tanggalBerakhir,
      statusAktif: statusAktif === "true",
    };
    if (!isEdit) body.kodeVoucher = generateVoucherCode(namaPromo);

    try {
      const response = await fetch(
        isEdit
          ? `/api/proxy/promotions/${promo?.idPromo}`
          : "/api/proxy/promotions",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setServerError(payload.pesan || "Promo gagal disimpan.");
        setSaving(false);
        return;
      }
      onSaved("Promo berhasil disimpan.");
    } catch {
      setServerError("Promo gagal disimpan. Coba lagi.");
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={isEdit ? "Sunting Promo" : "Tambah Promo"}
      onClose={onClose}
      dismissible={!saving}
      initialFocusRef={nameRef}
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
            disabled={saving}
          >
            {saving ? "Menyimpan..." : "Simpan Promo"}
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
          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <label className={styles.fieldLabel} htmlFor={`${baseId}-nama`}>
              Nama Promo <span aria-hidden="true">*</span>
            </label>
            <input
              ref={nameRef}
              id={`${baseId}-nama`}
              className={styles.input}
              value={namaPromo}
              onChange={(event) => setNamaPromo(event.target.value)}
              aria-invalid={Boolean(errors.namaPromo)}
              aria-describedby={
                errors.namaPromo ? `${baseId}-nama-error` : undefined
              }
            />
            {errors.namaPromo ? (
              <p id={`${baseId}-nama-error`} className={styles.fieldError}>
                {errors.namaPromo}
              </p>
            ) : null}
          </div>

          <div className={styles.fieldGroup}>
            <Dropdown
              label="Jenis Diskon *"
              value={jenisDiskon}
              options={JENIS_OPTIONS}
              onSelect={setJenisDiskon}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel} htmlFor={`${baseId}-nilai`}>
              Nilai Diskon <span aria-hidden="true">*</span>
            </label>
            <input
              id={`${baseId}-nilai`}
              className={styles.input}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={nilaiDiskon}
              onChange={(event) => setNilaiDiskon(event.target.value)}
              aria-invalid={Boolean(errors.nilaiDiskon)}
              aria-describedby={
                errors.nilaiDiskon ? `${baseId}-nilai-error` : undefined
              }
            />
            {errors.nilaiDiskon ? (
              <p id={`${baseId}-nilai-error`} className={styles.fieldError}>
                {errors.nilaiDiskon}
              </p>
            ) : null}
          </div>

          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel} htmlFor={`${baseId}-minimal`}>
              Minimal Transaksi <span aria-hidden="true">*</span>
            </label>
            <input
              id={`${baseId}-minimal`}
              className={styles.input}
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              placeholder="Rp0"
              value={minimalTransaksi}
              onChange={(event) => setMinimalTransaksi(event.target.value)}
              aria-invalid={Boolean(errors.minimalTransaksi)}
              aria-describedby={
                errors.minimalTransaksi
                  ? `${baseId}-minimal-error`
                  : undefined
              }
            />
            {errors.minimalTransaksi ? (
              <p id={`${baseId}-minimal-error`} className={styles.fieldError}>
                {errors.minimalTransaksi}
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

          <div className={styles.fieldGroup}>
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

          <div className={styles.fieldGroup}>
            <Dropdown
              label="Status *"
              value={statusAktif}
              options={STATUS_OPTIONS}
              onSelect={setStatusAktif}
            />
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
