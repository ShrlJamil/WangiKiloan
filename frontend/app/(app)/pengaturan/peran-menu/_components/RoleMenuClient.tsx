"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Checkbox from "../../../../../components/Checkbox";
import Dropdown from "../../../../../components/Dropdown";
import { EmptyCard, PageHeader } from "../../../../../components/EmptyPage";
import Pagination, { usePagination } from "../../../../../components/Pagination";
import { invalidateSessionCache } from "../../../../../lib/session-cache";
import type {
  MenuPermission,
  PageStatus,
  PermissionKey,
  RoleMenu,
  RoleMenuResponse,
} from "./types";
import styles from "../peran-menu.module.css";

const DATA_ERROR_FALLBACK = "Checklist peran menu belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";

// Pemilik selalu tampil pertama, lalu Admin Cabang dan Kasir.
const ROLE_ORDER: Record<string, number> = {
  PEMILIK: 0,
  ADMIN_CABANG: 1,
  KASIR: 2,
};

const PERMISSION_COLUMNS: { key: PermissionKey; label: string }[] = [
  { key: "bisaBuat", label: "Buat" },
  { key: "bisaBaca", label: "Baca" },
  { key: "bisaUbah", label: "Ubah" },
  { key: "bisaHapus", label: "Hapus" },
];

function cloneMenu(menu: MenuPermission[]): MenuPermission[] {
  return menu.map((item) => ({ ...item }));
}

function sameMenu(a: MenuPermission[], b: MenuPermission[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, index) => {
    const other = b[index];
    return (
      item.kode === other.kode &&
      item.bisaBuat === other.bisaBuat &&
      item.bisaBaca === other.bisaBaca &&
      item.bisaUbah === other.bisaUbah &&
      item.bisaHapus === other.bisaHapus
    );
  });
}

function sortRoles(roles: RoleMenu[]): RoleMenu[] {
  return [...roles].sort(
    (a, b) => (ROLE_ORDER[a.kode] ?? 99) - (ROLE_ORDER[b.kode] ?? 99),
  );
}

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat checklist peran menu...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2, 3].map((row) => (
          <span key={row} className={styles.skeletonRow} />
        ))}
      </div>
    </div>
  );
}

export default function RoleMenuClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [roles, setRoles] = useState<RoleMenu[]>([]);
  const [selectedRole, setSelectedRole] = useState("PEMILIK");
  // Draft dan snapshot tersimpan per peran, supaya pindah peran tidak
  // membuang perubahan yang belum disimpan.
  const [drafts, setDrafts] = useState<Record<string, MenuPermission[]>>({});
  const [saved, setSaved] = useState<Record<string, MenuPermission[]>>({});
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout supaya middleware tidak
    // memantulkan /login kembali ke halaman aplikasi.
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  const fetchRoles = useCallback(async (): Promise<RoleMenu[] | null> => {
    const response = await fetch("/api/proxy/role-menus", {
      cache: "no-store",
    });
    if (response.status === 401) {
      redirectToLogin();
      return null;
    }
    const payload = (await response.json().catch(() => ({}))) as RoleMenuResponse;
    if (response.status === 403) {
      setStatus("denied");
      setStatusMessage(payload.pesan || NO_ACCESS_MESSAGE);
      return null;
    }
    if (!response.ok) {
      throw new Error(payload.pesan || DATA_ERROR_FALLBACK);
    }
    return sortRoles(Array.isArray(payload.data) ? payload.data : []);
  }, [redirectToLogin]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setStatus("loading");
      setStatusMessage("");
      setActionError("");
      try {
        const data = await fetchRoles();
        if (cancelled || data === null) return;
        const nextDrafts: Record<string, MenuPermission[]> = {};
        const nextSaved: Record<string, MenuPermission[]> = {};
        for (const role of data) {
          nextDrafts[role.kode] = cloneMenu(role.menu);
          nextSaved[role.kode] = cloneMenu(role.menu);
        }
        setRoles(data);
        setDrafts(nextDrafts);
        setSaved(nextSaved);
        setSelectedRole((current) =>
          data.some((role) => role.kode === current)
            ? current
            : (data[0]?.kode ?? "PEMILIK"),
        );
        setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setStatus("error");
        setStatusMessage(
          error instanceof Error ? error.message : DATA_ERROR_FALLBACK,
        );
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [fetchRoles, reloadKey]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const role = roles.find((item) => item.kode === selectedRole) ?? roles[0];
  const menu = useMemo(
    () => (role ? (drafts[role.kode] ?? []) : []),
    [drafts, role],
  );
  const menuPage = usePagination(menu, 10, selectedRole);
  const locked = role?.terkunci === true || role?.kode === "PEMILIK";
  const busy = saving || resetting;

  const dirtyRoles = useMemo(() => {
    const dirty = new Set<string>();
    for (const item of roles) {
      if (!sameMenu(drafts[item.kode] ?? [], saved[item.kode] ?? [])) {
        dirty.add(item.kode);
      }
    }
    return dirty;
  }, [roles, drafts, saved]);
  const dirty = role ? dirtyRoles.has(role.kode) : false;

  function togglePermission(
    menuCode: string,
    key: PermissionKey,
    checked: boolean,
  ) {
    if (!role || locked || busy) return;
    setActionError("");
    setDrafts((current) => ({
      ...current,
      [role.kode]: (current[role.kode] ?? []).map((item) =>
        item.kode === menuCode ? { ...item, [key]: checked } : item,
      ),
    }));
  }

  async function save() {
    if (!role || locked || !dirty || busy) return;
    setSaving(true);
    setActionError("");
    try {
      const response = await fetch(
        `/api/proxy/role-menus/${encodeURIComponent(role.kode)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            menu: menu.map((item) => ({
              kode: item.kode,
              bisaBuat: item.bisaBuat,
              bisaBaca: item.bisaBaca,
              bisaUbah: item.bisaUbah,
              bisaHapus: item.bisaHapus,
            })),
          }),
        },
      );
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (response.status === 403) {
        setStatus("denied");
        setStatusMessage(payload.pesan || NO_ACCESS_MESSAGE);
        return;
      }
      if (!response.ok) {
        setActionError(payload.pesan || "Checklist belum bisa disimpan. Coba lagi.");
        return;
      }
      setSaved((current) => ({ ...current, [role.kode]: cloneMenu(menu) }));
      invalidateSessionCache("/api/proxy/menu");
      setNotice(`Checklist ${role.nama} disimpan`);
    } catch {
      setActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (!role || locked || busy) return;
    setResetting(true);
    setActionError("");
    try {
      const response = await fetch(
        `/api/proxy/role-menus/${encodeURIComponent(role.kode)}/reset`,
        { method: "POST" },
      );
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (response.status === 403) {
        setConfirmReset(false);
        setStatus("denied");
        setStatusMessage(payload.pesan || NO_ACCESS_MESSAGE);
        return;
      }
      if (!response.ok) {
        setConfirmReset(false);
        setActionError(payload.pesan || "Checklist belum bisa direset. Coba lagi.");
        return;
      }
      // Ambil ulang hanya peran ini, draft peran lain tetap utuh.
      const data = await fetchRoles();
      if (data === null) return;
      const fresh = data.find((item) => item.kode === role.kode);
      if (fresh) {
        setRoles(data);
        setDrafts((current) => ({
          ...current,
          [role.kode]: cloneMenu(fresh.menu),
        }));
        setSaved((current) => ({
          ...current,
          [role.kode]: cloneMenu(fresh.menu),
        }));
      }
      invalidateSessionCache("/api/proxy/menu");
      setConfirmReset(false);
      setNotice(`Checklist ${role.nama} dikembalikan ke bawaan`);
    } catch {
      setConfirmReset(false);
      setActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Peran dan Menu"
        action={
          status === "ready" && role ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={locked || !dirty || busy}
              onClick={() => void save()}
            >
              {saving ? "Menyimpan" : "Simpan Perubahan"}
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
          <p>{statusMessage || NO_ACCESS_MESSAGE}</p>
        </EmptyCard>
      ) : status === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>
              {statusMessage || DATA_ERROR_FALLBACK}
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
      ) : !role || roles.length === 0 ? (
        <EmptyCard>
          <p>Belum ada peran yang bisa diatur.</p>
        </EmptyCard>
      ) : (
        <section className={styles.panel}>
          <div className={styles.toolbar}>
            <div className={styles.rolePicker}>
              <Dropdown
                label="Peran"
                value={role.kode}
                options={roles.map((item) => ({
                  value: item.kode,
                  label: dirtyRoles.has(item.kode)
                    ? `${item.nama} (belum disimpan)`
                    : item.nama,
                }))}
                onSelect={(value) => {
                  setSelectedRole(value);
                  setActionError("");
                }}
                disabled={busy}
              />
            </div>
            <div className={styles.toolbarActions}>
              {locked ? (
                <span className="badge badge-blue">Terkunci</span>
              ) : dirty ? (
                <span className="badge badge-amber">Ada perubahan</span>
              ) : null}
              <button
                type="button"
                className="btn btn-secondary"
                disabled={locked || busy}
                onClick={() => setConfirmReset(true)}
              >
                Reset Bawaan
              </button>
            </div>
          </div>

          {actionError ? (
            <p className={styles.actionError} role="alert">
              {actionError}
            </p>
          ) : null}

          {menu.length === 0 ? (
            <div className={styles.stateBlock}>
              <p className={styles.stateText}>
                Belum ada menu aktif untuk peran ini.
              </p>
            </div>
          ) : (
            <>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Menu</th>
                      {PERMISSION_COLUMNS.map((column) => (
                        <th
                          key={column.key}
                          scope="col"
                          className={styles.checkHeader}
                        >
                          {column.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {menuPage.pageItems.map((item) => (
                      <tr key={item.kode}>
                        <td className={styles.menuCell}>{item.label}</td>
                        {PERMISSION_COLUMNS.map((column) => (
                          <td key={column.key} className={styles.checkCell}>
                            <Checkbox
                              label={column.label}
                              ariaLabel={`${item.label} bisa ${column.label.toLowerCase()} untuk ${role.nama}`}
                              checked={item[column.key]}
                              disabled={locked || busy}
                              onChange={(checked) =>
                                togglePermission(item.kode, column.key, checked)
                              }
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={menuPage.page}
                totalPages={menuPage.totalPages}
                total={menuPage.total}
                start={menuPage.start}
                end={menuPage.end}
                onPageChange={menuPage.setPage}
              />
            </>
          )}
        </section>
      )}

      {confirmReset && role ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={() => {
            if (!resetting) setConfirmReset(false);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-label={`Reset checklist ${role.nama}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2>Reset checklist {role.nama}?</h2>
            <p className={styles.confirmText}>
              Checklist {role.nama} dikembalikan ke bawaan. Perubahan yang
              belum disimpan ikut hilang.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={resetting}
                onClick={() => setConfirmReset(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={resetting}
                onClick={() => void reset()}
              >
                {resetting ? "Mereset" : "Reset Bawaan"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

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
    </div>
  );
}
