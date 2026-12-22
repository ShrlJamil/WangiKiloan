"use client";

import { useId, useState } from "react";
import Checkbox from "../../../../components/Checkbox";
import Dropdown from "../../../../components/Dropdown";
import Dialog from "./Dialog";
import { loginRoles, roleLabel } from "./labels";
import type { Employee } from "./types";
import styles from "../pegawai.module.css";

type BranchOption = {
  idCabang: number;
  namaCabang: string;
};

type EmployeeFormDialogProps = {
  employee: Employee | null;
  branches: BranchOption[];
  jabatanSuggestions: string[];
  canGrantOwner: boolean;
  onClose: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
};

function validatePhone(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "Nomor telepon wajib diisi.";
  if (!/^[0-9+\-() ]+$/.test(trimmed)) {
    return "Nomor telepon hanya boleh berisi angka, spasi, +, -, atau tanda kurung.";
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    return "Nomor telepon harus 8 sampai 15 angka.";
  }
  return "";
}

export default function EmployeeFormDialog({
  employee,
  branches,
  jabatanSuggestions,
  canGrantOwner,
  onClose,
  onSaved,
  onUnauthorized,
}: EmployeeFormDialogProps) {
  const editing = employee !== null;
  const initialPeran = employee?.daftarPeran ?? [];
  const [nama, setNama] = useState(employee?.nama ?? "");
  const [username, setUsername] = useState(employee?.username ?? "");
  const [kataSandi, setKataSandi] = useState("");
  const [jabatan, setJabatan] = useState(employee?.jabatan ?? "");
  const [peran, setPeran] = useState<string[]>(
    editing ? initialPeran : ["KASIR"],
  );
  const [cabangId, setCabangId] = useState(
    employee?.cabangId ? String(employee.cabangId) : "",
  );
  const [nomorTelepon, setNomorTelepon] = useState(employee?.nomorTelepon ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const jabatanListId = useId();

  const branchOptions = [
    { value: "", label: "Pilih cabang" },
    ...branches.map((branch) => ({
      value: String(branch.idCabang),
      label: branch.namaCabang,
    })),
  ];

  function togglePeran(code: string, checked: boolean) {
    setPeran((previous) =>
      checked
        ? previous.includes(code)
          ? previous
          : [...previous, code]
        : previous.filter((item) => item !== code),
    );
  }

  async function submit() {
    const namaBersih = nama.trim();
    if (!namaBersih) {
      setError("Nama lengkap wajib diisi.");
      return;
    }
    if (!editing) {
      const usernameBersih = username.trim();
      if (!usernameBersih) {
        setError("Username wajib diisi.");
        return;
      }
      if (/\s/.test(usernameBersih)) {
        setError("Username tidak boleh mengandung spasi.");
        return;
      }
    }
    if (!editing && kataSandi.length < 6) {
      setError("Kata sandi minimal 6 karakter.");
      return;
    }
    if (editing && kataSandi.length > 0 && kataSandi.length < 6) {
      setError("Kata sandi baru minimal 6 karakter.");
      return;
    }
    if (!jabatan.trim()) {
      setError("Jabatan wajib diisi.");
      return;
    }
    if (branches.length > 0 && !cabangId) {
      setError("Cabang wajib dipilih.");
      return;
    }
    const phoneError = validatePhone(nomorTelepon);
    if (phoneError) {
      setError(phoneError);
      return;
    }
    if (!editing && peran.length === 0) {
      setError("Pilih minimal satu peran login.");
      return;
    }
    if (editing && peran.length === 0 && initialPeran.length > 0) {
      setError(
        "Peran login tidak bisa dikosongkan lewat form ini. Sisakan minimal satu peran.",
      );
      return;
    }

    setSaving(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        nama: namaBersih,
        jabatan: jabatan.trim(),
        nomorTelepon: nomorTelepon.trim(),
      };
      if (cabangId) body.cabangId = Number(cabangId);
      if (!editing) {
        body.username = username.trim();
        body.kataSandi = kataSandi;
        body.daftarPeran = peran;
      } else {
        if (peran.length > 0) body.daftarPeran = peran;
        if (kataSandi) body.kataSandi = kataSandi;
      }
      const response = await fetch(
        editing ? `/api/proxy/users/${employee.idPegawai}` : "/api/proxy/users",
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
        setError(payload.pesan || "Pegawai belum bisa disimpan.");
        return;
      }
      onSaved();
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={editing ? "Sunting Pegawai" : "Tambah Pegawai"}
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
            {saving ? "Menyimpan..." : "Simpan Pegawai"}
          </button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Nama Lengkap <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={nama}
              onChange={(event) => setNama(event.target.value)}
              placeholder="Nama pegawai"
              autoFocus
            />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Username <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="username"
              autoComplete="off"
              disabled={editing}
            />
            {editing ? (
              <span className={styles.formHint}>Username tidak dapat diubah.</span>
            ) : null}
          </label>
        </div>

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Kata Sandi {editing ? null : <span className={styles.requiredMark}>*</span>}
            </span>
            <input
              className={styles.input}
              type="password"
              value={kataSandi}
              onChange={(event) => setKataSandi(event.target.value)}
              placeholder={editing ? "Kosongkan bila tidak diubah" : "Minimal 6 karakter"}
              autoComplete="new-password"
            />
            <span className={styles.formHint}>
              {editing
                ? "Isi hanya bila ingin mereset kata sandi."
                : "Minimal 6 karakter."}
            </span>
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Jabatan <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={jabatan}
              onChange={(event) => setJabatan(event.target.value)}
              placeholder="Pilih atau ketik jabatan"
              list={jabatanListId}
            />
            <datalist id={jabatanListId}>
              {jabatanSuggestions.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
            <span className={styles.formHint}>
              Teks bebas, saran diambil dari jabatan yang sudah ada.
            </span>
          </label>
        </div>

        <div className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Peran Login</span>
          <div className={styles.roleCheckboxRow}>
            {loginRoles.map((code) => (
              <Checkbox
                key={code}
                label={roleLabel(code)}
                checked={peran.includes(code)}
                disabled={code === "PEMILIK" && !canGrantOwner}
                onChange={(checked) => togglePeran(code, checked)}
              />
            ))}
          </div>
          <span className={styles.formHint}>
            Boleh lebih dari satu peran. Pegawai tanpa peran login ditampilkan
            sebagai kurir atau staf non-login.
          </span>
        </div>

        <div className={styles.fieldRow}>
          <div className={styles.fieldGroup}>
            <Dropdown
              label="Cabang"
              value={cabangId}
              options={branchOptions}
              onSelect={setCabangId}
            />
            {branches.length === 0 ? (
              <span className={styles.formHint}>
                Data cabang belum tersedia. Muat ulang halaman lalu coba lagi.
              </span>
            ) : null}
          </div>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>
              Nomor Telepon <span className={styles.requiredMark}>*</span>
            </span>
            <input
              className={styles.input}
              value={nomorTelepon}
              onChange={(event) => setNomorTelepon(event.target.value)}
              placeholder="0812..."
              inputMode="tel"
            />
          </label>
        </div>

        {error ? (
          <p className={styles.formError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
