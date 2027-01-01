"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import Dropdown from "../../../../components/Dropdown";
import EmployeeFormDialog from "./EmployeeFormDialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import { roleLabel } from "./labels";
import type {
  AppConfig,
  Branch,
  Employee,
  MenuItem,
  MenuPermissions,
  PageStatus,
  Profile,
} from "./types";
import styles from "../pegawai.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import SearchBar from "../../../../components/SearchBar";
import Icon from "../../../../components/Icon";

const MENU_CODE = "pegawai";
const DATA_ERROR_FALLBACK = "Data pegawai belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";

type BranchOption = {
  idCabang: number;
  namaCabang: string;
};

const peranFilterOptions = [
  { value: "SEMUA", label: "Semua Peran" },
  { value: "PEMILIK", label: "Pemilik" },
  { value: "ADMIN_CABANG", label: "Admin Cabang" },
  { value: "KASIR", label: "Kasir" },
  { value: "TANPA", label: "Tanpa Akses Masuk" },
];

const statusFilterOptions = [
  { value: "SEMUA", label: "Semua Status" },
  { value: "AKTIF", label: "Aktif" },
  { value: "NONAKTIF", label: "Nonaktif" },
];

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat data pegawai...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2, 3].map((row) => (
          <span key={row} className={styles.skeletonRow} />
        ))}
      </div>
    </div>
  );
}

function KpiSkeleton() {
  return (
    <div className={styles.kpiGrid} aria-hidden="true">
      {[0, 1, 2].map((item) => (
        <div key={item} className={`${styles.panel} ${styles.kpiCard}`}>
          <span className={styles.skeletonLineShort} />
          <span className={styles.skeletonLineLong} />
        </div>
      ))}
    </div>
  );
}

export default function EmployeeClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeesLoading, setEmployeesLoading] = useState(true);
  const [employeesError, setEmployeesError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [canReadBranches, setCanReadBranches] = useState(false);
  const [search, setSearch] = useState("");
  const [peranFilter, setPeranFilter] = useState("SEMUA");
  const [cabangFilter, setCabangFilter] = useState("SEMUA");
  const [statusFilter, setStatusFilter] = useState("SEMUA");
  const [formTarget, setFormTarget] = useState<{ employee: Employee | null } | null>(
    null,
  );
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);
  const employeesSeqRef = useRef(0);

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
      setProfile(null);
      setFormTarget(null);
      employeesSeqRef.current += 1;

      try {
        const [menuResponse, configResponse, profileResponse] = await Promise.all([
          cachedSessionFetch("/api/proxy/menu", {
            cache: "no-store",
            signal: controller.signal,
          }),
          cachedSessionFetch("/api/proxy/config", {
            cache: "no-store",
            signal: controller.signal,
          }),
          cachedSessionFetch("/api/proxy/auth/me", {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);
        if (
          menuResponse.status === 401 ||
          configResponse.status === 401 ||
          profileResponse.status === 401
        ) {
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
        const profilePayload = profileResponse.ok
          ? ((await profileResponse.json().catch(() => null)) as Profile | null)
          : null;
        if (controller.signal.aborted) return;
        if (!menuResponse.ok) {
          setStatus("error");
          setStatusMessage(menuPayload.pesan || MENU_ERROR_FALLBACK);
          return;
        }
        const menuList = Array.isArray(menuPayload.data) ? menuPayload.data : [];
        const item = menuList.find((entry) => entry.kode === MENU_CODE);
        if (!item || !item.izin?.bisaBaca) {
          setStatus("denied");
          return;
        }
        const hakAkses =
          configPayload?.fiturOpsional?.hakAksesPemilikDanPegawai === true;
        const roles = Array.isArray(profilePayload?.daftarPeran)
          ? profilePayload?.daftarPeran ?? []
          : [];
        if (
          hakAkses &&
          !roles.includes("PEMILIK") &&
          !roles.includes("ADMIN_CABANG")
        ) {
          setStatus("denied");
          return;
        }
        setPermissions(item.izin);
        setConfig(configPayload);
        setProfile(profilePayload);
        setCanReadBranches(
          menuList.some(
            (entry) => entry.kode === "cabang" && entry.izin?.bisaBaca,
          ),
        );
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

  const loadEmployees = useCallback(async () => {
    const seq = ++employeesSeqRef.current;
    setEmployeesLoading(true);
    setEmployeesError("");
    try {
      const response = await fetch("/api/proxy/users", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: Employee[];
        pesan?: string;
      };
      if (employeesSeqRef.current !== seq) return;
      if (!response.ok) {
        setEmployeesError(payload.pesan || DATA_ERROR_FALLBACK);
        return;
      }
      const items = Array.isArray(payload.data) ? payload.data : [];
      setEmployees(
        items.map((item) => ({
          ...item,
          // Kontrak peran login adalah daftarPeran; field peran tunggal
          // lama sengaja tidak dibaca.
          daftarPeran: Array.isArray(item.daftarPeran) ? item.daftarPeran : [],
          namaCabang: item.namaCabang ?? "",
        })),
      );
    } catch {
      if (employeesSeqRef.current !== seq) return;
      setEmployeesError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      if (employeesSeqRef.current === seq) setEmployeesLoading(false);
    }
  }, [redirectToLogin]);

  useEffect(() => {
    if (status !== "ready") return;
    void loadEmployees();
  }, [status, loadEmployees]);

  useEffect(() => {
    if (status !== "ready" || !canReadBranches) return;
    let cancelled = false;
    async function loadBranches() {
      try {
        const response = await cachedSessionFetch("/api/proxy/branches", {
          cache: "no-store",
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        if (!response.ok) return;
        const payload = (await response.json().catch(() => ({}))) as {
          data?: Branch[];
        };
        if (cancelled) return;
        setBranches(Array.isArray(payload.data) ? payload.data : []);
      } catch {
        // Nama cabang tetap tersedia dari baris pegawai.
      }
    }
    void loadBranches();
    return () => {
      cancelled = true;
    };
  }, [status, canReadBranches, redirectToLogin]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const hakAkses = config?.fiturOpsional?.hakAksesPemilikDanPegawai === true;
  const actorRoles = useMemo(
    () => (Array.isArray(profile?.daftarPeran) ? profile?.daftarPeran ?? [] : []),
    [profile],
  );
  const pengelola =
    !hakAkses ||
    actorRoles.includes("PEMILIK") ||
    actorRoles.includes("ADMIN_CABANG");
  const canCreate = pengelola && (permissions?.bisaBuat ?? false);
  const canUpdate = pengelola && (permissions?.bisaUbah ?? false);
  const canGrantOwner = !hakAkses || actorRoles.includes("PEMILIK");

  const branchOptions = useMemo<BranchOption[]>(() => {
    const map = new Map<number, string>();
    for (const branch of branches) map.set(branch.idCabang, branch.namaCabang);
    for (const employee of employees) {
      if (employee.cabangId === null) continue;
      const nama = employee.namaCabang?.trim();
      if (nama) map.set(employee.cabangId, nama);
      else if (!map.has(employee.cabangId)) {
        map.set(employee.cabangId, `Cabang ${employee.cabangId}`);
      }
    }
    return Array.from(map, ([idCabang, namaCabang]) => ({ idCabang, namaCabang })).sort(
      (a, b) => a.namaCabang.localeCompare(b.namaCabang),
    );
  }, [branches, employees]);

  const cabangFilterOptions = useMemo(() => {
    const options = [
      { value: "SEMUA", label: "Semua Cabang" },
      ...branchOptions.map((branch) => ({
        value: String(branch.idCabang),
        label: branch.namaCabang,
      })),
    ];
    if (employees.some((employee) => employee.cabangId === null)) {
      options.push({ value: "TANPA", label: "Tanpa Cabang" });
    }
    return options;
  }, [branchOptions, employees]);

  const jabatanSuggestions = useMemo(() => {
    const set = new Set(["Pemilik", "Admin Cabang", "Kasir", "Kurir"]);
    for (const employee of employees) {
      const jabatan = employee.jabatan?.trim();
      if (jabatan) set.add(jabatan);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [employees]);

  const kpi = useMemo(() => {
    const aktif = employees.filter((employee) => employee.statusAktif);
    return {
      pegawaiAktif: aktif.length,
      adminCabang: aktif.filter((employee) =>
        employee.daftarPeran.includes("ADMIN_CABANG"),
      ).length,
      kasir: aktif.filter((employee) => employee.daftarPeran.includes("KASIR"))
        .length,
    };
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const query = search.trim().toLowerCase();
    return employees.filter((employee) => {
      if (
        query &&
        !`${employee.nama} ${employee.username}`.toLowerCase().includes(query)
      ) {
        return false;
      }
      if (peranFilter === "TANPA") {
        if (employee.daftarPeran.length > 0) return false;
      } else if (
        peranFilter !== "SEMUA" &&
        !employee.daftarPeran.includes(peranFilter)
      ) {
        return false;
      }
      if (cabangFilter === "TANPA") {
        if (employee.cabangId !== null) return false;
      } else if (
        cabangFilter !== "SEMUA" &&
        String(employee.cabangId) !== cabangFilter
      ) {
        return false;
      }
      if (statusFilter === "AKTIF" && !employee.statusAktif) return false;
      if (statusFilter === "NONAKTIF" && employee.statusAktif) return false;
      return true;
    });
  }, [employees, search, peranFilter, cabangFilter, statusFilter]);
  const employeePage = usePagination(filteredEmployees, 10, `${search}|${peranFilter}|${cabangFilter}|${statusFilter}`);

  async function toggleStatus(employee: Employee) {
    setBusyId(employee.idPegawai);
    setActionError("");
    try {
      const response = await fetch(`/api/proxy/users/${employee.idPegawai}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statusAktif: !employee.statusAktif }),
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setActionError(payload.pesan || "Status pegawai belum bisa diubah.");
        return;
      }
      setNotice(
        employee.statusAktif
          ? `${employee.nama} dinonaktifkan.`
          : `${employee.nama} diaktifkan.`,
      );
      await loadEmployees();
    } catch {
      setActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  function rowActions(employee: Employee): RowAction[] {
    if (!canUpdate || busyId === employee.idPegawai) return [];
    const actions: RowAction[] = [
      {
        key: "edit",
        label: "Sunting",
        onSelect: () => setFormTarget({ employee }),
      },
    ];
    const isOwner = employee.daftarPeran.includes("PEMILIK");
    const isSelf = employee.idPegawai === profile?.idPegawai;
    if (!employee.statusAktif) {
      actions.push({
        key: "toggle",
        label: "Aktifkan",
        onSelect: () => void toggleStatus(employee),
      });
    } else if (!isOwner && !isSelf) {
      actions.push({
        key: "toggle",
        label: "Nonaktifkan",
        onSelect: () => void toggleStatus(employee),
      });
    }
    return actions;
  }

  function handleSaved() {
    setFormTarget(null);
    setNotice("Pegawai berhasil disimpan");
    void loadEmployees();
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Pegawai"
        action={
          status === "ready" && canCreate ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setFormTarget({ employee: null })}
            >
              Tambah Pegawai
            </button>
          ) : undefined
        }
      />

      {status === "loading" ? (
        <>
          <KpiSkeleton />
          <section className={`${styles.panel} ${styles.card}`}>
            <TableSkeleton />
          </section>
        </>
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
          <div className={styles.kpiGrid}>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="users" size={17} /></span><span className={styles.kpiLabel}>Pegawai Aktif</span></span>
              <span className={styles.kpiValue}>{kpi.pegawaiAktif}</span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="shield" size={17} /></span><span className={styles.kpiLabel}>Admin Cabang</span></span>
              <span className={styles.kpiValue}>{kpi.adminCabang}</span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="wallet" size={17} /></span><span className={styles.kpiLabel}>Kasir</span></span>
              <span className={styles.kpiValue}>{kpi.kasir}</span>
            </div>
          </div>

          <div className={styles.filterBar}>
                        <SearchBar value={search} onChange={setSearch} placeholder="Nama / username" label="Cari nama atau username" className={styles.searchField} />
            <Dropdown
              label="Peran"
              value={peranFilter}
              options={peranFilterOptions}
              onSelect={setPeranFilter}
            />
            <Dropdown
              label="Cabang"
              value={cabangFilter}
              options={cabangFilterOptions}
              onSelect={setCabangFilter}
            />
            <Dropdown
              label="Status"
              value={statusFilter}
              options={statusFilterOptions}
              onSelect={setStatusFilter}
            />
          </div>

          {actionError ? (
            <p className={`${styles.errorText} ${styles.pageMessage}`} role="alert">
              {actionError}
            </p>
          ) : null}

          <section className={`${styles.panel} ${styles.card}`} aria-busy={employeesLoading}>
            {employeesLoading && employees.length === 0 ? (
              <TableSkeleton />
            ) : employeesError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{employeesError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadEmployees()}
                >
                  Coba lagi
                </button>
              </div>
            ) : filteredEmployees.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>
                    {employees.length === 0
                      ? "Belum ada pegawai."
                      : "Belum ada pegawai pada filter ini"}
                  </p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Daftar pegawai">
                  <thead>
                    <tr>
                      <th>Nama</th>
                      <th>Nama Pengguna</th>
                      <th>Jabatan</th>
                      <th>Peran</th>
                      <th>Cabang</th>
                      <th>Nomor Telepon</th>
                      <th>Status</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employeePage.pageItems.map((employee) => (
                      <tr key={employee.idPegawai}>
                        <td className={styles.nameCell}>{employee.nama}</td>
                        <td data-label="Username" className={styles.cell}>
                          {employee.username}
                        </td>
                        <td data-label="Jabatan" className={styles.cell}>
                          {employee.jabatan || "-"}
                        </td>
                        <td data-label="Peran" className={styles.cell}>
                          <span className={styles.rolePills}>
                            {employee.daftarPeran.length === 0 ? (
                              <span className="badge badge-gray">
                                Tanpa Akses Masuk
                              </span>
                            ) : (
                              employee.daftarPeran.map((role) => (
                                <span key={role} className="badge badge-blue">
                                  {roleLabel(role)}
                                </span>
                              ))
                            )}
                          </span>
                        </td>
                        <td data-label="Cabang" className={styles.cell}>
                          {employee.namaCabang || "-"}
                        </td>
                        <td data-label="Telepon" className={styles.cell}>
                          {employee.nomorTelepon || "-"}
                        </td>
                        <td data-label="Status" className={styles.cell}>
                          <span
                            className={`badge ${employee.statusAktif ? "badge-green" : "badge-gray"}`}
                          >
                            {employee.statusAktif ? "Aktif" : "Nonaktif"}
                          </span>
                        </td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu
                            actions={rowActions(employee)}
                            label={`Aksi pegawai ${employee.nama}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={employeePage.page} totalPages={employeePage.totalPages} total={employeePage.total} start={employeePage.start} end={employeePage.end} onPageChange={employeePage.setPage} />
              </>
            )}
          </section>
        </>
      )}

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

      {formTarget ? (
        <EmployeeFormDialog
          employee={formTarget.employee}
          branches={branchOptions}
          jabatanSuggestions={jabatanSuggestions}
          canGrantOwner={canGrantOwner}
          onClose={() => setFormTarget(null)}
          onSaved={handleSaved}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
