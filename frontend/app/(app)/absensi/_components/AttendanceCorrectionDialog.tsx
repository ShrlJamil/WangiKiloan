"use client";

import { useState } from "react";
import Dialog from "./Dialog";
import { jakartaToday, jamUntukInput } from "./format";
import type { AttendanceRow } from "./types";
import styles from "../absensi.module.css";
import DatePicker from "../../../../components/DatePicker";

type AttendanceCorrectionDialogProps = {
  row: AttendanceRow;
  selectedDate: string;
  canCreate: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onUnauthorized: () => void;
};

export default function AttendanceCorrectionDialog({
  row,
  selectedDate,
  canCreate,
  onClose,
  onSaved,
  onUnauthorized,
}: AttendanceCorrectionDialogProps) {
  const [tanggal, setTanggal] = useState(row.tanggal || selectedDate);
  const [jamMasuk, setJamMasuk] = useState(jamUntukInput(row.jamMasuk));
  const [jamKeluar, setJamKeluar] = useState(jamUntukInput(row.jamKeluar));
  const [catatan, setCatatan] = useState(row.catatan ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const hasRecord = row.idAbsensi !== null;
  const today = jakartaToday();

  async function submit() {
    if (!catatan.trim()) {
      setError("Catatan koreksi wajib diisi.");
      return;
    }
    if (jamMasuk && jamKeluar && jamKeluar < jamMasuk) {
      setError("Jam pulang tidak boleh sebelum jam masuk.");
      return;
    }
    if (!hasRecord) {
      if (!canCreate) {
        setError("Anda tidak punya izin mencatat masuk untuk membuat absensi ini.");
        return;
      }
      if (tanggal !== today) {
        setError(
          "Belum ada absensi pada tanggal itu. Catat masuk hanya bisa dilakukan untuk hari ini.",
        );
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      let absensiID = row.idAbsensi;
      if (!hasRecord) {
        const createResponse = await fetch("/api/proxy/attendance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jenis: "MASUK",
            pegawaiId: row.idPegawai,
            catatan: catatan.trim(),
          }),
        });
        if (createResponse.status === 401) {
          onUnauthorized();
          return;
        }
        const created = (await createResponse.json().catch(() => ({}))) as {
          idAbsensi?: number;
          pesan?: string;
        };
        if (!createResponse.ok || typeof created.idAbsensi !== "number") {
          setError(created.pesan || "Absensi masuk belum bisa dicatat.");
          return;
        }
        absensiID = created.idAbsensi;
      }
      const response = await fetch(`/api/proxy/attendance/${absensiID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tanggal,
          jamMasuk,
          jamKeluar,
          catatan: catatan.trim(),
        }),
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setError(payload.pesan || "Absensi belum bisa dikoreksi.");
        return;
      }
      onSaved("Absensi berhasil dikoreksi");
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Koreksi Absensi"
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
            {saving ? "Menyimpan..." : "Simpan Koreksi"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Pegawai</span>
            <input
              className={styles.input}
              value={row.namaPegawai}
              readOnly
              aria-label="Pegawai"
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Tanggal <span className={styles.requiredMark}>*</span>
            </span>
            <DatePicker
              className={styles.input}
              value={tanggal}
              onChange={setTanggal}
              required
              ariaLabel="Tanggal koreksi absensi"
            />
          </label>
        </div>

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Jam Masuk</span>
            <input
              className={styles.input}
              type="time"
              value={jamMasuk}
              onChange={(event) => setJamMasuk(event.target.value)}
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Jam Pulang</span>
            <input
              className={styles.input}
              type="time"
              value={jamKeluar}
              onChange={(event) => setJamKeluar(event.target.value)}
            />
          </label>
        </div>

        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>
            Catatan Koreksi <span className={styles.requiredMark}>*</span>
          </span>
          <textarea
            className={styles.textarea}
            value={catatan}
            onChange={(event) => setCatatan(event.target.value)}
            placeholder="Alasan koreksi, misalnya lupa absen pulang"
          />
        </label>

        {!hasRecord ? (
          <p className={styles.formHint}>
            Belum ada absensi pada tanggal ini. Menyimpan koreksi akan mencatat
            masuk lebih dulu sebelum jam diperbarui.
          </p>
        ) : null}

        {error ? (
          <p className={styles.formError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
