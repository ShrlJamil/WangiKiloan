"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import DatePicker from "../../../../components/DatePicker";
import AttendanceCorrectionDialog from "./AttendanceCorrectionDialog";
import RowActionsMenu, { type RowAction } from "./RowActionsMenu";
import {
  formatJam,
  formatNumber,
  formatRupiahTight,
  jakartaToday,
  statusBadge,
  statusLabel,
} from "./format";
import type {
  AppConfig,
  AttendanceResponse,
  AttendanceRow,
  AttendanceSummary,
  CommissionResponse,
  CommissionRow,
  CommissionSummary,
  MenuItem,
  MenuPermissions,
  PageStatus,
  Profile,
} from "./types";
import styles from "../absensi.module.css";
import Pagination, { usePagination } from "../../../../components/Pagination";
import { cachedSessionFetch } from "../../../../lib/session-cache";
import Icon from "../../../../components/Icon";

const MENU_CODE = "absensi-komisi";
const FEATURE_KEY = "absensiDanKomisiPegawai";
const DATA_ERROR_FALLBACK = "Data absensi belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";
const INACTIVE_MESSAGE = "Fitur Absensi dan Komisi tidak aktif di paket saat ini.";
const KOMISI_TERBATAS_MESSAGE =
  "Rekap komisi hanya untuk pemilik atau admin cabang.";

function TableSkeleton() {
  return (
    <div className={styles.stateBlock} role="status" aria-live="polite">
      <p className={styles.stateText}>Memuat data...</p>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1, 2].map((row) => (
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

export default function AttendanceClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [pengaturanMenu, setPengaturanMenu] = useState<MenuPermissions | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [selectedDate, setSelectedDate] = useState(jakartaToday());
  const [attendanceRows, setAttendanceRows] = useState<AttendanceRow[]>([]);
  const [attendanceSummary, setAttendanceSummary] =
    useState<AttendanceSummary | null>(null);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [attendanceError, setAttendanceError] = useState("");
  const [commissionRows, setCommissionRows] = useState<CommissionRow[]>([]);
  const [commissionSummary, setCommissionSummary] =
    useState<CommissionSummary | null>(null);
  const [commissionLoading, setCommissionLoading] = useState(true);
  const [commissionError, setCommissionError] = useState("");
  const [correctionTarget, setCorrectionTarget] =
    useState<AttendanceRow | null>(null);
  const [busyRowId, setBusyRowId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [persenDraft, setPersenDraft] = useState("");
  const [persenTouched, setPersenTouched] = useState(false);
  const [savingPersen, setSavingPersen] = useState(false);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const commissionPage = usePagination(commissionRows, 10, selectedDate);
  const attendancePage = usePagination(attendanceRows, 10, selectedDate);

  const redirectingRef = useRef(false);
  const attendanceSeqRef = useRef(0);
  const commissionSeqRef = useRef(0);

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
      setPengaturanMenu(null);
      setConfig(null);
      setProfile(null);
      setCorrectionTarget(null);
      attendanceSeqRef.current += 1;
      commissionSeqRef.current += 1;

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
        if (!item) {
          const featureActive = configPayload?.fiturOpsional?.[FEATURE_KEY];
          setStatus(featureActive === false ? "inactive" : "denied");
          return;
        }
        if (!item.izin?.bisaBaca) {
          setStatus("denied");
          return;
        }
        setPermissions(item.izin);
        setPengaturanMenu(
          menuList.find((entry) => entry.kode === "pengaturan")?.izin ?? null,
        );
        setConfig(configPayload);
        setProfile(profilePayload);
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

  const loadAttendance = useCallback(
    async (tanggal: string) => {
      const seq = ++attendanceSeqRef.current;
      setAttendanceLoading(true);
      setAttendanceError("");
      try {
        const response = await fetch(
          `/api/proxy/attendance?tanggal=${encodeURIComponent(tanggal)}`,
          { cache: "no-store" },
        );
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as Partial<
          AttendanceResponse
        > & { pesan?: string };
        if (attendanceSeqRef.current !== seq) return;
        if (!response.ok) {
          setAttendanceError(payload.pesan || DATA_ERROR_FALLBACK);
          return;
        }
        setAttendanceRows(Array.isArray(payload.data) ? payload.data : []);
        setAttendanceSummary(payload.ringkasan ?? null);
      } catch {
        if (attendanceSeqRef.current !== seq) return;
        setAttendanceError("Server belum bisa dihubungi. Coba lagi.");
      } finally {
        if (attendanceSeqRef.current === seq) setAttendanceLoading(false);
      }
    },
    [redirectToLogin],
  );

  const loadCommissions = useCallback(
    async (periode: string) => {
      const seq = ++commissionSeqRef.current;
      setCommissionLoading(true);
      setCommissionError("");
      try {
        const response = await fetch(
          `/api/proxy/commissions?periode=${encodeURIComponent(periode)}`,
          { cache: "no-store" },
        );
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as Partial<
          CommissionResponse
        > & { pesan?: string };
        if (commissionSeqRef.current !== seq) return;
        if (!response.ok) {
          setCommissionError(payload.pesan || "Rekap komisi belum bisa dimuat.");
          return;
        }
        setCommissionRows(Array.isArray(payload.data) ? payload.data : []);
        setCommissionSummary(payload.ringkasan ?? null);
      } catch {
        if (commissionSeqRef.current !== seq) return;
        setCommissionError("Server belum bisa dihubungi. Coba lagi.");
      } finally {
        if (commissionSeqRef.current === seq) setCommissionLoading(false);
      }
    },
    [redirectToLogin],
  );

  const hakAkses = config?.fiturOpsional?.hakAksesPemilikDanPegawai === true;
  const actorRoles = useMemo(
    () => (Array.isArray(profile?.daftarPeran) ? profile?.daftarPeran ?? [] : []),
    [profile],
  );
  const pengelola =
    !hakAkses ||
    actorRoles.includes("PEMILIK") ||
    actorRoles.includes("ADMIN_CABANG");
  const actorIsOwner = !hakAkses || actorRoles.includes("PEMILIK");
  const canCreate = permissions?.bisaBuat ?? false;
  const canUpdate = permissions?.bisaUbah ?? false;
  const canCorrect = canUpdate && pengelola;
  const canSavePersen =
    (pengaturanMenu?.bisaUbah ?? false) && actorIsOwner;

  const komisiPersen =
    attendanceSummary?.komisiPersen ?? commissionSummary?.komisiPersen ?? 0;

  useEffect(() => {
    if (persenTouched) return;
    setPersenDraft(String(komisiPersen));
  }, [komisiPersen, persenTouched]);

  useEffect(() => {
    if (status !== "ready") return;
    void loadAttendance(selectedDate);
  }, [status, selectedDate, loadAttendance]);

  useEffect(() => {
    if (status !== "ready") return;
    if (!pengelola) {
      commissionSeqRef.current += 1;
      setCommissionRows([]);
      setCommissionSummary(null);
      setCommissionLoading(false);
      setCommissionError(KOMISI_TERBATAS_MESSAGE);
      return;
    }
    void loadCommissions(selectedDate.slice(0, 7));
  }, [status, selectedDate, pengelola, loadCommissions]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function catatAbsensi(row: AttendanceRow, jenis: "MASUK" | "PULANG") {
    setBusyRowId(row.idPegawai);
    setActionError("");
    try {
      const response = await fetch("/api/proxy/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jenis, pegawaiId: row.idPegawai }),
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setActionError(payload.pesan || "Absensi belum bisa dicatat.");
        return;
      }
      setNotice(
        `${row.namaPegawai} tercatat ${jenis === "MASUK" ? "masuk" : "pulang"}.`,
      );
      await Promise.allSettled([
        loadAttendance(selectedDate),
        pengelola ? loadCommissions(selectedDate.slice(0, 7)) : Promise.resolve(),
      ]);
    } catch {
      setActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setBusyRowId(null);
    }
  }

  async function simpanPersen() {
    const nilai = Number(persenDraft.replace(",", "."));
    if (!Number.isFinite(nilai) || nilai < 0 || nilai > 100) {
      setActionError("Persentase komisi harus angka 0 sampai 100.");
      return;
    }
    setSavingPersen(true);
    setActionError("");
    try {
      const response = await fetch("/api/proxy/pengaturan/komisi.persen", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nilai }),
      });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        pesan?: string;
      };
      if (!response.ok) {
        setActionError(payload.pesan || "Persentase komisi belum bisa disimpan.");
        return;
      }
      setNotice("Persentase komisi disimpan.");
      setPersenTouched(false);
      await Promise.allSettled([
        loadAttendance(selectedDate),
        pengelola ? loadCommissions(selectedDate.slice(0, 7)) : Promise.resolve(),
      ]);
    } catch {
      setActionError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSavingPersen(false);
    }
  }

  function attendanceActions(row: AttendanceRow): RowAction[] {
    if (busyRowId === row.idPegawai) return [];
    const actions: RowAction[] = [];
    const sudahMasuk = Boolean(row.jamMasuk);
    const sudahPulang = Boolean(row.jamKeluar);
    const bolehCatat =
      canCreate && (row.idPegawai === profile?.idPegawai || pengelola);
    if (bolehCatat) {
      if (!sudahMasuk) {
        actions.push({
          key: "masuk",
          label: "Catat Masuk",
          onSelect: () => void catatAbsensi(row, "MASUK"),
        });
      } else if (!sudahPulang) {
        actions.push({
          key: "pulang",
          label: "Catat Pulang",
          onSelect: () => void catatAbsensi(row, "PULANG"),
        });
      }
    }
    if (canCorrect) {
      actions.push({
        key: "koreksi",
        label: "Koreksi Absensi",
        onSelect: () => setCorrectionTarget(row),
      });
    }
    return actions;
  }

  function handleCorrected(message: string) {
    setCorrectionTarget(null);
    setNotice(message);
    void loadAttendance(selectedDate);
    if (pengelola) void loadCommissions(selectedDate.slice(0, 7));
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Absensi dan Komisi"
        action={
          <label className={styles.dateField}>
            <span className={styles.dateLabel}>Tanggal</span>
            <DatePicker
              className={styles.dateInput}
              value={selectedDate}
              onChange={setSelectedDate}
              required
              ariaLabel="Tanggal absensi"
            />
          </label>
        }
      />

      {status === "loading" ? (
        <>
          <KpiSkeleton />
          <section className={`${styles.panel} ${styles.card}`}>
            <TableSkeleton />
          </section>
          <section className={`${styles.panel} ${styles.card}`}>
            <TableSkeleton />
          </section>
        </>
      ) : status === "denied" ? (
        <EmptyCard>
          <p>{NO_ACCESS_MESSAGE}</p>
        </EmptyCard>
      ) : status === "inactive" ? (
        <EmptyCard>
          <p>{INACTIVE_MESSAGE}</p>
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
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="calendar-check" size={17} /></span><span className={styles.kpiLabel}>Hadir Hari Ini</span></span>
              <span className={styles.kpiValue}>
                {attendanceSummary ? formatNumber(attendanceSummary.hadir) : "…"}
              </span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="clock" size={17} /></span><span className={styles.kpiLabel}>Belum Absen Masuk</span></span>
              <span className={styles.kpiValue}>
                {attendanceSummary
                  ? formatNumber(attendanceSummary.belumAbsen)
                  : "…"}
              </span>
            </div>
            <div className={`${styles.panel} ${styles.kpiCard}`}>
              <span className="summary-head"><span className="icon-chip icon-chip-sm" aria-hidden="true"><Icon name="coins" size={17} /></span><span className={styles.kpiLabel}>Komisi Bulan Ini</span></span>
              <span className={styles.kpiValue}>
                {attendanceSummary
                  ? formatRupiahTight(attendanceSummary.totalKomisiBulanIni)
                  : "…"}
              </span>
            </div>
          </div>

          {actionError ? (
            <p className={`${styles.errorText} ${styles.pageMessage}`} role="alert">
              {actionError}
            </p>
          ) : null}

          <section
            className={`${styles.panel} ${styles.card}`}
            aria-label="Absensi hari ini"
          >
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>Absensi Hari Ini</h2>
            </div>
            {attendanceLoading && attendanceRows.length === 0 ? (
              <TableSkeleton />
            ) : attendanceError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{attendanceError}</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadAttendance(selectedDate)}
                >
                  Coba lagi
                </button>
              </div>
            ) : attendanceRows.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>Belum ada absensi pada tanggal ini</p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <div className={styles.tableWrap} aria-busy={attendanceLoading}>
                <table className={styles.table} aria-label="Absensi pegawai">
                  <thead>
                    <tr>
                      <th>Pegawai</th>
                      <th>Jabatan</th>
                      <th>Jam Masuk</th>
                      <th>Jam Pulang</th>
                      <th>Status</th>
                      <th className={styles.actionsHeader}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attendancePage.pageItems.map((row) => (
                      <tr key={row.idPegawai}>
                        <td className={styles.nameCell}>
                          {row.namaPegawai}
                          {row.namaCabang ? (
                            <span className={styles.cellSub}>{row.namaCabang}</span>
                          ) : null}
                        </td>
                        <td data-label="Jabatan" className={styles.cell}>
                          {row.jabatan || "-"}
                        </td>
                        <td data-label="Jam Masuk" className={styles.cell}>
                          {row.jamMasuk ? (
                            formatJam(row.jamMasuk)
                          ) : (
                            <span className={styles.mutedText}>belum masuk</span>
                          )}
                        </td>
                        <td data-label="Jam Pulang" className={styles.cell}>
                          {row.jamKeluar ? (
                            formatJam(row.jamKeluar)
                          ) : (
                            <span className={styles.mutedText}>belum pulang</span>
                          )}
                        </td>
                        <td data-label="Status" className={styles.cell}>
                          <span className={statusBadge(row.status)}>
                            {statusLabel(row.status)}
                          </span>
                        </td>
                        <td className={styles.actionCell}>
                          <RowActionsMenu
                            actions={attendanceActions(row)}
                            label={`Aksi absensi ${row.namaPegawai}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={attendancePage.page} totalPages={attendancePage.totalPages} total={attendancePage.total} start={attendancePage.start} end={attendancePage.end} onPageChange={attendancePage.setPage} />
              </>
            )}
          </section>

          <section
            className={`${styles.panel} ${styles.card}`}
            aria-label="Rekap komisi bulan ini"
          >
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>Rekap Komisi Bulan Ini</h2>
              {canSavePersen ? (
                <div className={styles.persenControl}>
                  <label
                    className={styles.persenLabel}
                    htmlFor="persen-komisi"
                  >
                    Persentase komisi
                  </label>
                  <input
                    id="persen-komisi"
                    className={styles.persenInput}
                    value={persenDraft}
                    onChange={(event) => {
                      setPersenTouched(true);
                      setPersenDraft(event.target.value);
                    }}
                    inputMode="decimal"
                  />
                  <span className={styles.persenUnit}>persen</span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={savingPersen}
                    onClick={() => void simpanPersen()}
                  >
                    {savingPersen ? "Menyimpan..." : "Simpan"}
                  </button>
                </div>
              ) : null}
            </div>
            {commissionLoading && commissionRows.length === 0 ? (
              <TableSkeleton />
            ) : commissionError ? (
              <div className={styles.stateBlock}>
                <p className={styles.errorText}>{commissionError}</p>
                {pengelola ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() =>
                      void loadCommissions(selectedDate.slice(0, 7))
                    }
                  >
                    Coba lagi
                  </button>
                ) : null}
              </div>
            ) : commissionRows.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyCard>
                  <p>Belum ada data komisi pada periode ini.</p>
                </EmptyCard>
              </div>
            ) : (
              <>
              <div className={styles.tableWrap} aria-busy={commissionLoading}>
                <table className={styles.table} aria-label="Rekap komisi pegawai">
                  <thead>
                    <tr>
                      <th>Pegawai</th>
                      <th>Transaksi Ditangani</th>
                      <th>Nilai Transaksi</th>
                      <th>Persentase</th>
                      <th>Komisi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {commissionPage.pageItems.map((row) => (
                      <tr key={row.idPegawai}>
                        <td className={styles.nameCell}>{row.namaPegawai}</td>
                        <td data-label="Transaksi" className={styles.cell}>
                          {formatNumber(row.jumlahTransaksi)} transaksi
                        </td>
                        <td
                          data-label="Nilai Transaksi"
                          className={`${styles.cell} ${styles.moneyCell}`}
                        >
                          {formatRupiahTight(row.totalTransaksi)}
                        </td>
                        <td data-label="Persentase" className={styles.cell}>
                          {formatNumber(row.komisiPersen)} persen
                        </td>
                        <td
                          data-label="Komisi"
                          className={`${styles.cell} ${styles.moneyCell}`}
                        >
                          {formatRupiahTight(row.totalKomisi)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {commissionSummary ? (
                    <tfoot>
                      <tr>
                        <td data-label="Pegawai" className={styles.totalCell}>
                          Total
                        </td>
                        <td data-label="Transaksi" className={styles.totalCell}>
                          {formatNumber(commissionSummary.jumlahTransaksi)} transaksi
                        </td>
                        <td
                          data-label="Nilai Transaksi"
                          className={styles.totalCell}
                        >
                          {formatRupiahTight(commissionSummary.totalTransaksi)}
                        </td>
                        <td data-label="Persentase" className={styles.totalCell}>
                          {formatNumber(commissionSummary.komisiPersen)} persen
                        </td>
                        <td data-label="Komisi" className={styles.totalCell}>
                          {formatRupiahTight(commissionSummary.totalKomisi)}
                        </td>
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
              <Pagination page={commissionPage.page} totalPages={commissionPage.totalPages} total={commissionPage.total} start={commissionPage.start} end={commissionPage.end} onPageChange={commissionPage.setPage} />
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

      {correctionTarget ? (
        <AttendanceCorrectionDialog
          row={correctionTarget}
          selectedDate={selectedDate}
          canCreate={canCreate}
          onClose={() => setCorrectionTarget(null)}
          onSaved={handleCorrected}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
