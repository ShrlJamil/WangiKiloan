"use client";

import { useState } from "react";
import Checkbox from "../../../../components/Checkbox";
import Dialog from "./Dialog";
import WilayahPicker from "./WilayahPicker";
import type { Branch } from "./types";
import styles from "../cabang.module.css";

type BranchFormDialogProps = {
  branch: Branch | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onUnauthorized: () => void;
};

export default function BranchFormDialog({
  branch,
  onClose,
  onSaved,
  onUnauthorized,
}: BranchFormDialogProps) {
  const editing = branch !== null;
  const awalPusat = branch?.cabangPusat ?? branch?.pusat ?? false;
  const [namaCabang, setNamaCabang] = useState(branch?.namaCabang ?? "");
  const [kodeCabang, setKodeCabang] = useState(branch?.kodeCabang ?? "");
  const [desaKode, setDesaKode] = useState(branch?.desaKode ?? "");
  const [kampung, setKampung] = useState(branch?.kampung ?? "");
  const [rt, setRt] = useState(branch?.rt ?? "");
  const [rw, setRw] = useState(branch?.rw ?? "");
  const [jalan, setJalan] = useState(branch?.alamat ?? "");
  const [patokan, setPatokan] = useState(branch?.patokan ?? "");
  const [kodePos, setKodePos] = useState(branch?.kodePos ?? "");
  const [nomorTelepon, setNomorTelepon] = useState(branch?.nomorTelepon ?? "");
  const [pusat, setPusat] = useState(awalPusat);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    const nama = namaCabang.trim();
    if (!nama) {
      setError("Nama cabang wajib diisi.");
      return;
    }
    if (!editing && !/^[A-Za-z]{3}$/.test(kodeCabang.trim())) {
      setError("Kode cabang harus 3 huruf, misalnya PST.");
      return;
    }
    if (!desaKode) {
      setError("Pilih desa atau kelurahan cabang.");
      return;
    }
    if (!jalan.trim()) {
      setError("Jalan dan nomor wajib diisi.");
      return;
    }
    if (!kodePos.trim()) {
      setError("Kode pos wajib diisi.");
      return;
    }
    if (!nomorTelepon.trim()) {
      setError("Nomor telepon wajib diisi.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        namaCabang: nama,
        desaKode,
        kampung: kampung.trim(),
        rt: rt.trim(),
        rw: rw.trim(),
        alamat: jalan.trim(),
        patokan: patokan.trim(),
        kodePos: kodePos.trim(),
        nomorTelepon: nomorTelepon.trim(),
      };
      if (!editing) {
        body.kodeCabang = kodeCabang.trim().toUpperCase();
        body.cabangPusat = pusat;
      }
      const response = await fetch(
        editing ? `/api/proxy/branches/${branch.idCabang}` : "/api/proxy/branches",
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
        setError(payload.pesan || "Cabang belum bisa disimpan.");
        return;
      }
      if (editing && pusat && !awalPusat) {
        const centerResponse = await fetch(
          `/api/proxy/branches/${branch.idCabang}/center`,
          { method: "POST" },
        );
        if (centerResponse.status === 401) {
          onUnauthorized();
          return;
        }
        const centerPayload = (await centerResponse.json().catch(() => ({}))) as {
          pesan?: string;
        };
        if (!centerResponse.ok) {
          setError(
            centerPayload.pesan ||
              "Cabang tersimpan, tetapi penanda pusat belum bisa dipindahkan.",
          );
          return;
        }
      }
      onSaved("Cabang berhasil disimpan");
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={editing ? "Sunting Cabang" : "Tambah Cabang"}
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
            {saving ? "Menyimpan..." : "Simpan Cabang"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Nama Cabang <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={namaCabang}
              onChange={(event) => setNamaCabang(event.target.value)}
              placeholder="WangiKiloan Pusat"
              autoFocus
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Kode Cabang <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={kodeCabang}
              onChange={(event) =>
                setKodeCabang(event.target.value.toUpperCase().slice(0, 3))
              }
              placeholder="PST"
              maxLength={3}
              disabled={editing}
            />
            {editing ? (
              <span className={styles.formHint}>Kode cabang tidak dapat diubah.</span>
            ) : (
              <span className={styles.formHint}>Tiga huruf, dipakai awalan nota.</span>
            )}
          </label>
        </div>

        <WilayahPicker
          defaultDesaKode={branch?.desaKode ?? ""}
          onChange={setDesaKode}
          onUnauthorized={onUnauthorized}
        />

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Kampung</span>
            <input
              className={styles.input}
              value={kampung}
              onChange={(event) => setKampung(event.target.value)}
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>RT</span>
            <input
              className={styles.input}
              value={rt}
              onChange={(event) => setRt(event.target.value)}
            />
          </label>
        </div>

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>RW</span>
            <input
              className={styles.input}
              value={rw}
              onChange={(event) => setRw(event.target.value)}
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Jalan dan Nomor <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={jalan}
              onChange={(event) => setJalan(event.target.value)}
              placeholder="Jalan Yudanagara Nomor 12"
            />
          </label>
        </div>

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Patokan</span>
            <input
              className={styles.input}
              value={patokan}
              onChange={(event) => setPatokan(event.target.value)}
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Kode Pos <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={kodePos}
              onChange={(event) => setKodePos(event.target.value)}
              placeholder="46121"
              inputMode="numeric"
            />
          </label>
        </div>

        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>
            Nomor Telepon <span className={styles.requiredMark}>*</span>
          </span>
          <input
            className={styles.input}
            value={nomorTelepon}
            onChange={(event) => setNomorTelepon(event.target.value)}
            placeholder="0265-123456"
            inputMode="tel"
          />
        </label>

        <Checkbox
          checked={pusat}
          onChange={setPusat}
          label="Jadikan Cabang Pusat"
          disabled={editing && awalPusat}
        />
        {editing && awalPusat ? (
          <p className={styles.formHint}>
            Penanda pusat berpindah dengan menjadikan cabang lain sebagai pusat.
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
