"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "../../../../components/EmptyPage";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import { roleLabels, type Employee, type ItemMenu } from "../../../../lib/types";
import QrisPrintDialog from "./QrisPrintDialog";
import styles from "../pengaturan.module.css";

type Setting = {
  kunci: string;
  label: string;
  tipe: string;
  grup: string;
  nilai: unknown;
};

type Gate = "loading" | "ready" | "noaccess" | "error";

// Kunci gambar dipetakan ke jenis lampiran pada POST /api/attachments.
const IMAGE_ATTACHMENT_KIND: Record<string, string> = {
  "gerai.logo": "LOGO_GERAI",
  "qris.gambar": "GAMBAR_QRIS",
};

const WHATSAPP_MARKERS = [
  "{nama}",
  "{nomorNota}",
  "{sisaTagihan}",
  "{tautanPelacakan}",
  "{status}",
];

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function valueToText(nilai: unknown): string {
  if (typeof nilai === "string") return nilai;
  if (typeof nilai === "number") return String(nilai);
  return "";
}

function numberSuffix(kunci: string): string {
  if (kunci === "pengingat.batasHari") return "hari";
  if (kunci === "komisi.persen") return "%";
  return "";
}

function validateSetting(setting: Setting, text: string): string {
  if (setting.kunci === "gerai.nama" && !text.trim()) {
    return "Nama gerai wajib diisi.";
  }
  if (setting.kunci === "whatsapp.templatSiapDiambil" && !text.trim()) {
    return "Templat WhatsApp wajib diisi.";
  }
  if (setting.tipe === "angka") {
    const number = Number(text.replace(",", "."));
    if (text.trim() === "" || Number.isNaN(number)) {
      return `${setting.label} harus berupa angka.`;
    }
    if (
      setting.kunci === "pengingat.batasHari" &&
      (!Number.isInteger(number) || number < 1)
    ) {
      return "Batas hari pengingat harus bilangan bulat positif.";
    }
    if (setting.kunci === "komisi.persen" && (number < 0 || number > 100)) {
      return "Persen komisi harus antara 0 dan 100.";
    }
  }
  return "";
}

// Pengaturan Gerai. Daftar kunci hanya dari GET /api/pengaturan
// sehingga modul yang tidak aktif di paket tidak tampil. Simpan
// memakai PUT /api/pengaturan/:kunci per kunci yang berubah dan
// hanya pemilik yang bisa mengubah, backend menegakkannya juga.
export default function SettingsClient() {
  const router = useRouter();
  const [gate, setGate] = useState<Gate>("loading");
  const [gateError, setGateError] = useState("");
  const [settings, setSettings] = useState<Setting[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [canUpdateMenu, setCanUpdateMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imageBusyKey, setImageBusyKey] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState("");
  const [printOpen, setPrintOpen] = useState(false);
  const redirectingRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const templateRef = useRef<HTMLTextAreaElement | null>(null);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 4000);
  }, []);

  const isOwner = Boolean(
    employee &&
      (employee.peran === "PEMILIK" ||
        employee.daftarPeran?.includes("PEMILIK")),
  );
  const canEdit = isOwner && canUpdateMenu;

  const load = useCallback(async () => {
    setGate("loading");
    setGateError("");
    try {
      const [settingsResponse, meResponse, menuResponse] = await Promise.all([
        fetch("/api/proxy/pengaturan", { cache: "no-store" }),
        cachedSessionFetch("/api/proxy/auth/me"),
        cachedSessionFetch("/api/proxy/menu"),
      ]);
      if (
        settingsResponse.status === 401 ||
        meResponse.status === 401 ||
        menuResponse.status === 401
      ) {
        redirectToLogin();
        return;
      }
      if (meResponse.ok) {
        setEmployee((await meResponse.json()) as Employee);
      }
      if (menuResponse.ok) {
        const menuPayload = (await menuResponse.json()) as {
          data?: ItemMenu[];
        };
        const item = (menuPayload.data ?? []).find(
          (entry) => entry.kode === "pengaturan",
        );
        setCanUpdateMenu(Boolean(item?.izin?.bisaUbah));
      }
      const payload = (await settingsResponse.json().catch(() => ({}))) as {
        data?: Setting[];
        pesan?: string;
      };
      if (settingsResponse.status === 403) {
        setGateError(payload.pesan || "");
        setGate("noaccess");
        return;
      }
      if (!settingsResponse.ok) {
        setGateError(payload.pesan || "Pengaturan belum bisa dimuat.");
        setGate("error");
        return;
      }
      const list = Array.isArray(payload.data) ? payload.data : [];
      const initial: Record<string, string> = {};
      for (const setting of list) {
        initial[setting.kunci] = valueToText(setting.nilai);
      }
      setSettings(list);
      setValues(initial);
      setSaved(initial);
      setFieldErrors({});
      setGate("ready");
    } catch {
      setGateError("Server belum bisa dihubungi. Coba lagi.");
      setGate("error");
    }
  }, [redirectToLogin]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const grouped: { grup: string; items: Setting[] }[] = [];
    for (const setting of settings) {
      const existing = grouped.find((entry) => entry.grup === setting.grup);
      if (existing) existing.items.push(setting);
      else grouped.push({ grup: setting.grup, items: [setting] });
    }
    return grouped;
  }, [settings]);

  const changedKeys = useMemo(
    () =>
      settings
        .filter(
          (setting) =>
            setting.tipe !== "gambar" &&
            (values[setting.kunci] ?? "") !== (saved[setting.kunci] ?? ""),
        )
        .map((setting) => setting.kunci),
    [settings, values, saved],
  );

  function announceBranding(nextValues: Record<string, string>) {
    window.dispatchEvent(
      new CustomEvent("wk-branding", {
        detail: {
          namaGerai: nextValues["gerai.nama"] ?? saved["gerai.nama"] ?? "",
          logoGerai: nextValues["gerai.logo"] ?? saved["gerai.logo"] ?? "",
        },
      }),
    );
  }

  async function putSetting(kunci: string, nilai: string | number) {
    const response = await fetch(
      `/api/proxy/pengaturan/${encodeURIComponent(kunci)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nilai }),
        cache: "no-store",
      },
    );
    if (response.status === 401) {
      redirectToLogin();
      return { ok: false, pesan: "" };
    }
    const payload = (await response.json().catch(() => ({}))) as {
      pesan?: string;
    };
    return {
      ok: response.ok,
      pesan: payload.pesan || "Pengaturan belum bisa disimpan.",
    };
  }

  async function saveChanges() {
    if (!canEdit || saving || changedKeys.length === 0) return;
    const errors: Record<string, string> = {};
    for (const kunci of changedKeys) {
      const setting = settings.find((entry) => entry.kunci === kunci);
      if (!setting) continue;
      const message = validateSetting(setting, values[kunci] ?? "");
      if (message) errors[kunci] = message;
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    const nextSaved = { ...saved };
    const failures: Record<string, string> = {};
    for (const kunci of changedKeys) {
      const setting = settings.find((entry) => entry.kunci === kunci);
      if (!setting) continue;
      const text = values[kunci] ?? "";
      const nilai =
        setting.tipe === "angka"
          ? Number(text.replace(",", "."))
          : kunci === "gerai.nama"
            ? text.trim()
            : text;
      const result = await putSetting(kunci, nilai);
      if (result.ok) {
        nextSaved[kunci] = String(nilai);
      } else if (result.pesan) {
        failures[kunci] = result.pesan;
      }
    }
    setSaved(nextSaved);
    setValues((previous) => ({ ...previous, ...nextSaved }));
    setFieldErrors(failures);
    setSaving(false);
    if (Object.keys(failures).length > 0) {
      showToast("Sebagian pengaturan belum tersimpan. Periksa pesan di bawah kolomnya.");
      return;
    }
    announceBranding(nextSaved);
    router.refresh();
    showToast("Pengaturan gerai disimpan.");
  }

  function resetChanges() {
    setValues(saved);
    setFieldErrors({});
  }

  async function handleImageFile(
    setting: Setting,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canEdit || imageBusyKey) return;
    const setImageError = (message: string) =>
      setFieldErrors((previous) => ({ ...previous, [setting.kunci]: message }));
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setImageError("Gambar harus berformat PNG, JPEG, atau WebP.");
      return;
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      setImageError("Ukuran gambar harus antara 1 byte dan 2 MB.");
      return;
    }
    setImageBusyKey(setting.kunci);
    setImageError("");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("read"));
        reader.readAsDataURL(file);
      });
      // Unggah lewat lampiran data URL, lalu simpan ke kunci
      // pengaturan gambar yang sama sesuai kontrak.
      const upload = await fetch("/api/proxy/attachments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jenis: IMAGE_ATTACHMENT_KIND[setting.kunci],
          namaBerkas: file.name,
          dataUrl,
        }),
        cache: "no-store",
      });
      if (upload.status === 401) {
        redirectToLogin();
        return;
      }
      const uploadPayload = (await upload.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!upload.ok) {
        setImageError(uploadPayload.pesan || "Gambar belum bisa diunggah.");
        return;
      }
      const result = await putSetting(setting.kunci, dataUrl);
      if (!result.ok) {
        if (result.pesan) setImageError(result.pesan);
        return;
      }
      const nextSaved = { ...saved, [setting.kunci]: dataUrl };
      setSaved(nextSaved);
      setValues((previous) => ({ ...previous, [setting.kunci]: dataUrl }));
      if (setting.kunci === "gerai.logo") {
        announceBranding(nextSaved);
        router.refresh();
      }
      showToast(
        setting.kunci === "gerai.logo"
          ? "Logo gerai disimpan."
          : "Gambar QRIS disimpan.",
      );
    } catch {
      setImageError("Gambar belum bisa diunggah. Coba lagi.");
    } finally {
      setImageBusyKey("");
    }
  }

  async function removeImage(setting: Setting) {
    if (!canEdit || imageBusyKey) return;
    setImageBusyKey(setting.kunci);
    setFieldErrors((previous) => ({ ...previous, [setting.kunci]: "" }));
    try {
      const result = await putSetting(setting.kunci, "");
      if (!result.ok) {
        if (result.pesan) {
          setFieldErrors((previous) => ({
            ...previous,
            [setting.kunci]: result.pesan,
          }));
        }
        return;
      }
      const nextSaved = { ...saved, [setting.kunci]: "" };
      setSaved(nextSaved);
      setValues((previous) => ({ ...previous, [setting.kunci]: "" }));
      if (setting.kunci === "gerai.logo") {
        announceBranding(nextSaved);
        router.refresh();
      }
      showToast(
        setting.kunci === "gerai.logo"
          ? "Logo gerai dihapus."
          : "Gambar QRIS dihapus.",
      );
    } finally {
      setImageBusyKey("");
    }
  }

  function insertMarker(marker: string) {
    const textarea = templateRef.current;
    const kunci = "whatsapp.templatSiapDiambil";
    const current = values[kunci] ?? "";
    if (!textarea) {
      setValues((previous) => ({ ...previous, [kunci]: current + marker }));
      return;
    }
    const start = textarea.selectionStart ?? current.length;
    const end = textarea.selectionEnd ?? current.length;
    const next = current.slice(0, start) + marker + current.slice(end);
    setValues((previous) => ({ ...previous, [kunci]: next }));
    window.requestAnimationFrame(() => {
      textarea.focus();
      const cursor = start + marker.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  }

  const roleText = employee
    ? (employee.daftarPeran?.length
        ? employee.daftarPeran
        : [employee.peran]
      )
        .map((role) => roleLabels[role] ?? role)
        .join(", ")
    : "";

  const headerAction =
    gate === "ready" && canEdit ? (
      <div className={styles.headerActions}>
        {changedKeys.length > 0 ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={saving}
            onClick={resetChanges}
          >
            Batalkan Perubahan
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving || changedKeys.length === 0}
          aria-busy={saving}
          onClick={() => void saveChanges()}
        >
          {saving ? "Menyimpan..." : "Simpan Pengaturan"}
        </button>
      </div>
    ) : null;

  return (
    <div className={styles.page}>
      <PageHeader title="Pengaturan Gerai" action={headerAction} />

      {gate === "loading" ? (
        <section className={styles.stateCard} role="status" aria-live="polite">
          <p className={styles.stateTitle}>Memuat pengaturan...</p>
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2].map((row) => (
              <span key={row} className={styles.skeletonRow} />
            ))}
          </div>
        </section>
      ) : gate === "noaccess" ? (
        <section className={styles.stateCard}>
          <p className={styles.stateTitle}>Akses khusus pemilik</p>
          <p className={styles.stateText}>
            Pengaturan gerai hanya bisa diubah oleh pemilik
            {roleText ? `, akun kamu berperan sebagai ${roleText}` : ""}.
            Hubungi pemilik gerai bila ada pengaturan yang perlu diganti.
          </p>
          {gateError ? (
            <p className={styles.errorText} role="alert">
              {gateError}
            </p>
          ) : null}
        </section>
      ) : gate === "error" ? (
        <section className={styles.stateCard}>
          <p className={styles.stateTitle}>Pengaturan belum bisa dimuat</p>
          <p className={styles.errorText} role="alert">
            {gateError}
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void load()}
          >
            Coba Lagi
          </button>
        </section>
      ) : (
        <>
          {!canEdit ? (
            <p className={styles.accessBanner} role="alert">
              Pengaturan gerai hanya bisa diubah oleh pemilik
              {roleText ? `, akun kamu berperan sebagai ${roleText}` : ""}.
              Kamu bisa melihat isinya, kolomnya terkunci.
            </p>
          ) : null}

          <div className={styles.grid}>
            {groups.map((group) => (
              <section
                key={group.grup}
                className={`${styles.card}${
                  group.grup === "WhatsApp" ? ` ${styles.cardWide}` : ""
                }`}
                aria-label={`Pengaturan ${group.grup}`}
              >
                <h2 className={styles.cardTitle}>{group.grup}</h2>
                {group.items.map((setting) => {
                  const text = values[setting.kunci] ?? "";
                  const error = fieldErrors[setting.kunci];
                  if (setting.tipe === "gambar") {
                    const isQris = setting.kunci === "qris.gambar";
                    const busy = imageBusyKey === setting.kunci;
                    return (
                      <div key={setting.kunci} className={styles.field}>
                        <span className={styles.fieldLabel}>
                          {setting.label}
                        </span>
                        <div
                          className={`${styles.imagePreview}${
                            isQris ? ` ${styles.qrisPreview}` : ""
                          }`}
                        >
                          {text ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={text} alt={setting.label} />
                          ) : (
                            <p className={styles.emptyImage}>
                              {isQris
                                ? "Belum ada gambar QRIS"
                                : "Belum ada logo gerai, logo bawaan yang tampil"}
                            </p>
                          )}
                        </div>
                        <div className={styles.imageActions}>
                          <input
                            ref={(element) => {
                              fileInputsRef.current[setting.kunci] = element;
                            }}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            hidden
                            aria-label={`Pilih berkas ${setting.label}`}
                            onChange={(event) =>
                              void handleImageFile(setting, event)
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={!canEdit || busy}
                            aria-busy={busy}
                            onClick={() =>
                              fileInputsRef.current[setting.kunci]?.click()
                            }
                          >
                            {busy
                              ? "Mengunggah..."
                              : text
                                ? isQris
                                  ? "Ganti Gambar QRIS"
                                  : "Ganti Logo"
                                : isQris
                                  ? "Unggah Gambar QRIS"
                                  : "Unggah Logo"}
                          </button>
                          {text ? (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={!canEdit || busy}
                              onClick={() => void removeImage(setting)}
                            >
                              Hapus
                            </button>
                          ) : null}
                          {isQris ? (
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => setPrintOpen(true)}
                            >
                              Cetak QRIS
                            </button>
                          ) : null}
                        </div>
                        {error ? (
                          <p className={styles.errorText} role="alert">
                            {error}
                          </p>
                        ) : null}
                      </div>
                    );
                  }

                  if (setting.tipe === "teks-panjang") {
                    return (
                      <div key={setting.kunci} className={styles.field}>
                        <label
                          className={styles.fieldLabel}
                          htmlFor={`pengaturan-${setting.kunci}`}
                        >
                          {setting.label}
                        </label>
                        <textarea
                          ref={
                            setting.kunci === "whatsapp.templatSiapDiambil"
                              ? templateRef
                              : undefined
                          }
                          id={`pengaturan-${setting.kunci}`}
                          className={styles.textarea}
                          value={text}
                          disabled={!canEdit}
                          onChange={(event) => {
                            setValues((previous) => ({
                              ...previous,
                              [setting.kunci]: event.target.value,
                            }));
                            setFieldErrors((previous) => ({
                              ...previous,
                              [setting.kunci]: "",
                            }));
                          }}
                        />
                        {setting.kunci === "whatsapp.templatSiapDiambil" ? (
                          <div
                            className={styles.markerRow}
                            aria-label="Penanda templat WhatsApp"
                          >
                            {WHATSAPP_MARKERS.map((marker) => (
                              <button
                                key={marker}
                                type="button"
                                className={styles.markerButton}
                                disabled={!canEdit}
                                onClick={() => insertMarker(marker)}
                              >
                                {marker}
                              </button>
                            ))}
                          </div>
                        ) : null}
                        {error ? (
                          <p className={styles.errorText} role="alert">
                            {error}
                          </p>
                        ) : null}
                      </div>
                    );
                  }

                  const suffix = numberSuffix(setting.kunci);
                  const input = (
                    <input
                      id={`pengaturan-${setting.kunci}`}
                      className={styles.input}
                      type="text"
                      inputMode={setting.tipe === "angka" ? "decimal" : undefined}
                      autoComplete="off"
                      value={text}
                      disabled={!canEdit}
                      onChange={(event) => {
                        const next =
                          setting.kunci === "pengingat.batasHari"
                            ? event.target.value.replace(/\D/g, "")
                            : setting.kunci === "komisi.persen"
                              ? event.target.value.replace(/[^0-9.,]/g, "")
                              : event.target.value;
                        setValues((previous) => ({
                          ...previous,
                          [setting.kunci]: next,
                        }));
                        setFieldErrors((previous) => ({
                          ...previous,
                          [setting.kunci]: "",
                        }));
                      }}
                    />
                  );
                  return (
                    <div key={setting.kunci} className={styles.field}>
                      <label
                        className={styles.fieldLabel}
                        htmlFor={`pengaturan-${setting.kunci}`}
                      >
                        {setting.label}
                      </label>
                      {suffix ? (
                        <div className={styles.numberWrap}>
                          {input}
                          <span className={styles.suffix}>{suffix}</span>
                        </div>
                      ) : (
                        input
                      )}
                      {error ? (
                        <p className={styles.errorText} role="alert">
                          {error}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </section>
            ))}
          </div>

          {canEdit ? (
            <div className={styles.footerActions}>
              {changedKeys.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving}
                  onClick={resetChanges}
                >
                  Batalkan Perubahan
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving || changedKeys.length === 0}
                aria-busy={saving}
                onClick={() => void saveChanges()}
              >
                {saving ? "Menyimpan..." : "Simpan Pengaturan"}
              </button>
            </div>
          ) : null}
        </>
      )}

      {toast ? (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}

      {printOpen ? (
        <QrisPrintDialog
          onClose={() => setPrintOpen(false)}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
