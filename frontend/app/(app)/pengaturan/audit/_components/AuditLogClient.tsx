"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Dropdown from "../../../../../components/Dropdown";
import DatePicker from "../../../../../components/DatePicker";
import { useResponsivePageSize } from "../../../../../components/Pagination";
import { EmptyCard, PageHeader } from "../../../../../components/EmptyPage";
import DetailDialog from "./DetailDialog";
import RowActionsMenu from "./RowActionsMenu";
import { formatWaktuAudit } from "./format";
import {
  AKSI_OPTIONS,
  aksiBadgeClass,
  aksiLabel,
  entitasTampil,
} from "./labels";
import type {
  AccessStatus,
  AppConfig,
  AuditLogEntry,
  AuditLogResponse,
  AuditSummary,
  EmployeeOption,
  MenuItem,
} from "./types";
import styles from "../audit.module.css";
import { cachedSessionFetch } from "../../../../../lib/session-cache";
import SearchBar from "../../../../../components/SearchBar";
import Icon from "../../../../../components/Icon";

const MENU_CODE = "log-audit";
const FEATURE_HAK_AKSES = "hakAksesPemilikDanPegawai";
const ACCESS_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const DATA_ERROR_FALLBACK = "Log audit belum bisa dimuat. Coba lagi.";
const EMPTY_MESSAGE = "Belum ada aktivitas pada filter ini";

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat log audit...</p>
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

export default function AuditLogClient() {
  const router = useRouter();

  const [accessStatus, setAccessStatus] = useState<AccessStatus>("loading");
  const [accessError, setAccessError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [employeesError, setEmployeesError] = useState("");

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [pegawaiId, setPegawaiId] = useState("");
  const [aksi, setAksi] = useState("");
  const [dari, setDari] = useState("");
  const [sampai, setSampai] = useState("");
  const [offset, setOffset] = useState(0);

  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [summary, setSummary] = useState<AuditSummary | null>(null);
  const [total, setTotal] = useState(0);
  const pageSize = useResponsivePageSize(10, 5);
  const [serverLimit, setServerLimit] = useState(10);
  const [loading, setLoading] = useState(false);
  const [dataError, setDataError] = useState("");
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);

  const previousPageSizeRef = useRef(pageSize);
  useEffect(() => {
    if (previousPageSizeRef.current !== pageSize) {
      previousPageSizeRef.current = pageSize;
      setOffset((current) => Math.floor(current / pageSize) * pageSize);
    }
  }, [pageSize]);

  const redirectingRef = useRef(false);
  const auditSeqRef = useRef(0);
  const employeesSeqRef = useRef(0);

  const redirectToLogin = useCallback(() => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    // Hapus sesi lama lewat route logout supaya middleware tidak
    // memantulkan /login kembali ke halaman aplikasi.
    void fetch("/api/auth/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => router.push("/login"));
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadAccess() {
      setAccessStatus("loading");
      setAccessError("");
      try {
        const [menuResponse, configResponse, profileResponse] = await Promise.all([
          cachedSessionFetch("/api/proxy/menu", { cache: "no-store", signal: controller.signal }),
          cachedSessionFetch("/api/proxy/config", { cache: "no-store", signal: controller.signal }),
          cachedSessionFetch("/api/proxy/auth/me", { cache: "no-store", signal: controller.signal }),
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
          ? ((await profileResponse.json().catch(() => null)) as {
              daftarPeran?: string[];
            } | null)
          : null;
        if (controller.signal.aborted) return;
        if (!menuResponse.ok) {
          setAccessStatus("error");
          setAccessError(menuPayload.pesan || ACCESS_ERROR_FALLBACK);
          return;
        }
        const menuList = Array.isArray(menuPayload.data) ? menuPayload.data : [];
        const item = menuList.find((entry) => entry.kode === MENU_CODE);
        if (!item || !item.izin?.bisaBaca) {
          setAccessStatus("denied");
          return;
        }
        // Backend hanya menegakkan pemilik saat fitur Hak Akses aktif.
        const hakAkses = configPayload?.fiturOpsional?.[FEATURE_HAK_AKSES] === true;
        const daftarPeran = Array.isArray(profilePayload?.daftarPeran)
          ? profilePayload?.daftarPeran ?? []
          : [];
        if (hakAkses && !daftarPeran.includes("PEMILIK")) {
          setAccessStatus("denied");
          return;
        }
        setAccessStatus("ready");
      } catch {
        if (controller.signal.aborted) return;
        setAccessStatus("error");
        setAccessError("Server belum bisa dihubungi. Coba lagi.");
      }
    }

    void loadAccess();
    return () => controller.abort();
  }, [redirectToLogin, reloadKey]);

  const loadEmployees = useCallback(async () => {
    const seq = ++employeesSeqRef.current;
    setEmployeesError("");
    try {
      const response = await fetch("/api/proxy/users", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        data?: EmployeeOption[];
        pesan?: string;
      };
      if (employeesSeqRef.current !== seq) return;
      if (!response.ok) {
        setEmployeesError(payload.pesan || "Daftar pegawai belum bisa dimuat.");
        return;
      }
      setEmployees(
        Array.isArray(payload.data)
          ? payload.data.map((item) => ({
              idPegawai: item.idPegawai,
              nama: item.nama,
              statusAktif: item.statusAktif,
            }))
          : [],
      );
    } catch {
      if (employeesSeqRef.current !== seq) return;
      setEmployeesError("Daftar pegawai belum bisa dimuat.");
    }
  }, [redirectToLogin]);

  useEffect(() => {
    if (accessStatus !== "ready") return;
    void loadEmployees();
  }, [accessStatus, loadEmployees]);

  // Pencarian ditunda sebentar supaya tidak memanggil API tiap ketukan.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setOffset(0);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadAudit = useCallback(async () => {
    const seq = ++auditSeqRef.current;
    setLoading(true);
    setDataError("");
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (pegawaiId) params.set("pegawaiId", pegawaiId);
    if (aksi) params.set("aksi", aksi);
    if (dari) params.set("dari", dari);
    if (sampai) params.set("sampai", sampai);
    params.set("limit", String(pageSize));
    params.set("offset", String(offset));

    try {
      const response = await fetch(`/api/proxy/audit-logs?${params.toString()}`, {
        cache: "no-store",
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as AuditLogResponse;
      if (auditSeqRef.current !== seq) return;
      if (!response.ok) {
        setDataError(payload.pesan || DATA_ERROR_FALLBACK);
        return;
      }
      setEntries(Array.isArray(payload.data) ? payload.data : []);
      setSummary(payload.ringkasan ?? null);
      setTotal(typeof payload.total === "number" ? payload.total : 0);
      setServerLimit(
        typeof payload.limit === "number" && payload.limit > 0
          ? payload.limit
          : pageSize,
      );
    } catch {
      if (auditSeqRef.current !== seq) return;
      setDataError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      if (auditSeqRef.current === seq) setLoading(false);
    }
  }, [
    aksi,
    dari,
    debouncedSearch,
    offset,
    pageSize,
    pegawaiId,
    redirectToLogin,
    sampai,
  ]);

  useEffect(() => {
    if (accessStatus !== "ready") return;
    void loadAudit();
  }, [accessStatus, loadAudit]);

  const pegawaiOptions = useMemo(
    () => [
      { value: "", label: "Semua Pegawai" },
      ...employees.map((employee) => ({
        value: String(employee.idPegawai),
        label:
          employee.statusAktif === false
            ? `${employee.nama} (nonaktif)`
            : employee.nama,
      })),
    ],
    [employees],
  );

  const aksiOptions = useMemo(
    () => [{ value: "", label: "Semua Aksi" }, ...AKSI_OPTIONS],
    [],
  );

  const halaman = Math.floor(offset / serverLimit) + 1;
  const totalHalaman = Math.max(1, Math.ceil(total / serverLimit));
  const mulai = total === 0 ? 0 : offset + 1;
  const akhir = Math.min(offset + entries.length, total);

  const kartu = [
    { label: "Aktivitas Hari Ini", icon: "history", value: summary?.aktivitasHariIni },
    { label: "Checklist Peran", icon: "shield", value: summary?.perubahanChecklist },
    { label: "Pengaturan", icon: "settings", value: summary?.perubahanPengaturan },
  ];

  return (
    <div className={styles.page}>
      <PageHeader title="Log Audit" />

      {accessStatus === "loading" ? (
        <>
          <KpiSkeleton />
          <section className={styles.panel}>
            <TableSkeleton />
          </section>
        </>
      ) : accessStatus === "denied" ? (
        <EmptyCard>
          <p>Anda tidak memiliki akses ke halaman ini.</p>
        </EmptyCard>
      ) : accessStatus === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>
              {accessError || ACCESS_ERROR_FALLBACK}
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
            {kartu.map((item) => (
              <div key={item.label} className={`${styles.panel} ${styles.kpiCard}`}>
                <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name={item.icon} size={17} /></span><span className={styles.kpiLabel}>{item.label}</span></span>
                <span className={styles.kpiValue}>
                  {dataError
                    ? "–"
                    : typeof item.value === "number"
                      ? item.value.toLocaleString("id-ID")
                      : "…"}
                </span>
              </div>
            ))}
          </div>

          <div className={styles.filterArea} aria-label="Filter log audit">
            <div className={styles.filterGrid}>
                            <SearchBar value={search} onChange={setSearch} placeholder="Kata kunci" label="Cari kata kunci" />

              <Dropdown
                label="Pegawai"
                value={pegawaiId}
                options={pegawaiOptions}
                onSelect={(value) => {
                  setPegawaiId(value);
                  setOffset(0);
                }}
              />

              <Dropdown
                label="Aksi"
                value={aksi}
                options={aksiOptions}
                onSelect={(value) => {
                  setAksi(value);
                  setOffset(0);
                }}
              />

              <label className={`${styles.filterField} ${styles.dateField}`}>
                <span className={styles.fieldLabel}>Tanggal Mulai</span>
                <DatePicker
                  className={styles.input}
                  value={dari}
                  max={sampai || undefined}
                  onChange={(value) => {
                    setDari(value);
                    setOffset(0);
                  }}
                  clearable
                  ariaLabel="Tanggal mulai log audit"
                />
              </label>

              <label className={`${styles.filterField} ${styles.dateField}`}>
                <span className={styles.fieldLabel}>Tanggal Berakhir</span>
                <DatePicker
                  className={styles.input}
                  value={sampai}
                  min={dari || undefined}
                  onChange={(value) => {
                    setSampai(value);
                    setOffset(0);
                  }}
                  clearable
                  ariaLabel="Tanggal berakhir log audit"
                />
              </label>
            </div>

            {employeesError ? (
              <p className={styles.inlineError} role="alert">
                {employeesError}{" "}
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => void loadEmployees()}
                >
                  Coba lagi
                </button>
              </p>
            ) : null}
            {dari && sampai && dari > sampai ? (
              <p className={styles.inlineHint}>
                Tanggal mulai melewati tanggal berakhir, hasil bisa kosong.
              </p>
            ) : null}
          </div>

          <section
            className={styles.panel}
            aria-label="Daftar log audit"
            aria-busy={loading}
          >
            {loading && entries.length === 0 ? (
              <TableSkeleton />
            ) : dataError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{dataError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadAudit()}
                >
                  Coba lagi
                </button>
              </div>
            ) : entries.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>{EMPTY_MESSAGE}</p>
                </EmptyCard>
              </div>
            ) : (
              <>
                <div className={styles.tableWrap}>
                  <table className={styles.table} aria-label="Tabel log audit">
                    <thead>
                      <tr>
                        <th>Waktu</th>
                        <th>Pegawai</th>
                        <th>Aksi</th>
                        <th>Entitas</th>
                        <th>Ringkasan Perubahan</th>
                        <th className={styles.actionsHeader}>Aksi Baris</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((entry) => (
                        <tr key={entry.id}>
                          <td data-label="Waktu" className={styles.waktuCell}>
                            {entry.dibuatPada
                              ? formatWaktuAudit(entry.dibuatPada)
                              : "-"}
                          </td>
                          <td data-label="Pegawai" className={styles.nameCell}>
                            {entry.pegawai || "Tidak tercatat"}
                          </td>
                          <td data-label="Aksi" className={styles.cell}>
                            <span className={aksiBadgeClass(entry.aksi)}>
                              {aksiLabel(entry.aksi)}
                            </span>
                          </td>
                          <td data-label="Entitas" className={styles.cell}>
                            <span className={styles.entityName}>
                              {entitasTampil(entry.entitas, entry.entitasId)}
                            </span>
                          </td>
                          <td
                            data-label="Ringkasan Perubahan"
                            className={styles.cell}
                          >
                            {entry.ringkasan || "-"}
                          </td>
                          <td className={styles.actionCell}>
                            <RowActionsMenu
                              actions={[
                                {
                                  key: "detail",
                                  label: "Lihat Detail",
                                  onSelect: () => setSelected(entry),
                                },
                              ]}
                              label={`Aksi log audit ${entry.ringkasan || entry.id}`}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {totalHalaman > 1 ? (
                  <div className={styles.pagination}>
                    <span className={styles.pageInfo}>
                      Menampilkan {mulai}–{akhir} dari{" "}
                      {total.toLocaleString("id-ID")}
                    </span>
                    <div className={styles.pageControls}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={offset === 0 || loading}
                        onClick={() =>
                          setOffset(Math.max(0, offset - serverLimit))
                        }
                      >
                        Sebelumnya
                      </button>
                      <span className={styles.pageStatus}>
                        Halaman {halaman} dari {totalHalaman}
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={offset + serverLimit >= total || loading}
                        onClick={() => setOffset(offset + serverLimit)}
                      >
                        Berikutnya
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </>
      )}

      {selected ? (
        <DetailDialog entry={selected} onClose={() => setSelected(null)} />
      ) : null}
    </div>
  );
}
