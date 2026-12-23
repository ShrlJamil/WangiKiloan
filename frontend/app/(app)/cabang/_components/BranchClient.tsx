"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import BranchFormDialog from "./BranchFormDialog";
import { alamatLengkap, formatNumber } from "./format";
import type {
  AppConfig,
  Branch,
  BranchListResponse,
  MenuItem,
  MenuPermissions,
  PageStatus,
  Profile,
} from "./types";
import styles from "../cabang.module.css";
import { cachedSessionFetch } from "../../../../lib/session-cache";

const MENU_CODE = "cabang";
const FEATURE_KEY = "banyakCabang";
const DATA_ERROR_FALLBACK = "Data cabang belum bisa dimuat. Coba lagi.";
const MENU_ERROR_FALLBACK = "Halaman belum bisa dimuat. Coba lagi.";
const NO_ACCESS_MESSAGE = "Anda tidak memiliki akses ke halaman ini.";
const INACTIVE_MESSAGE = "Fitur Banyak Cabang tidak aktif di paket saat ini.";
const ACTIVE_BRANCH_KEY = "wk_cabang_aktif";

function CardSkeleton() {
  return (
    <div className={styles.branchGrid} aria-hidden="true">
      {[0, 1].map((item) => (
        <div key={item} className={`${styles.panel} ${styles.branchCard}`}>
          <span className={styles.skeletonLineShort} />
          <span className={styles.skeletonLineLong} />
          <span className={styles.skeletonRow} />
          <span className={styles.skeletonRow} />
        </div>
      ))}
    </div>
  );
}

export default function BranchClient() {
  const router = useRouter();
  const [status, setStatus] = useState<PageStatus>("loading");
  const [statusMessage, setStatusMessage] = useState("");
  const [permissions, setPermissions] = useState<MenuPermissions | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [branchesError, setBranchesError] = useState("");
  const [formTarget, setFormTarget] = useState<{ branch: Branch | null } | null>(null);
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const redirectingRef = useRef(false);
  const branchesSeqRef = useRef(0);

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
      branchesSeqRef.current += 1;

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

  const loadBranches = useCallback(async () => {
    const seq = ++branchesSeqRef.current;
    setBranchesLoading(true);
    setBranchesError("");
    try {
      const response = await fetch("/api/proxy/branches", { cache: "no-store" });
      if (response.status === 401) {
        redirectToLogin();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as Partial<
        BranchListResponse
      > & { pesan?: string };
      if (branchesSeqRef.current !== seq) return;
      if (!response.ok) {
        setBranchesError(payload.pesan || DATA_ERROR_FALLBACK);
        return;
      }
      setBranches(Array.isArray(payload.data) ? payload.data : []);
    } catch {
      if (branchesSeqRef.current !== seq) return;
      setBranchesError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      if (branchesSeqRef.current === seq) setBranchesLoading(false);
    }
  }, [redirectToLogin]);

  useEffect(() => {
    if (status !== "ready") return;
    void loadBranches();
  }, [status, loadBranches]);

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

  function jadikanAktif(branch: Branch) {
    const value = String(branch.idCabang);
    try {
      window.localStorage.setItem(ACTIVE_BRANCH_KEY, value);
    } catch {
      // localStorage bisa diblokir; toast tetap memberi umpan balik.
    }
    window.dispatchEvent(new CustomEvent("wk:ganti-cabang", { detail: value }));
    setNotice("Cabang aktif diganti");
  }

  function handleSaved(message: string) {
    setFormTarget(null);
    setNotice(message);
    void loadBranches();
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Cabang"
        action={
          status === "ready" && canCreate ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setFormTarget({ branch: null })}
            >
              Tambah Cabang
            </button>
          ) : undefined
        }
      />

      {status === "loading" ? (
        <CardSkeleton />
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
      ) : branchesLoading && branches.length === 0 ? (
        <CardSkeleton />
      ) : branchesError ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>{branchesError}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadBranches()}
            >
              Coba lagi
            </button>
          </div>
        </EmptyCard>
      ) : branches.length === 0 ? (
        <EmptyCard>
          <p>Belum ada cabang. Tambahkan cabang pertama.</p>
        </EmptyCard>
      ) : (
        <div className={styles.branchGrid}>
          {branches.map((branch) => {
            const isPusat = branch.cabangPusat || branch.pusat;
            return (
              <article
                key={branch.idCabang}
                className={`${styles.panel} ${styles.branchCard}`}
              >
                <h2 className={styles.branchName}>{branch.namaCabang}</h2>
                <div className={styles.branchPills}>
                  {isPusat ? (
                    <span className="badge badge-blue">Cabang Pusat</span>
                  ) : null}
                  <span
                    className={`badge ${branch.statusAktif ? "badge-green" : "badge-gray"}`}
                  >
                    {branch.statusAktif ? "Aktif" : "Nonaktif"}
                  </span>
                </div>
                <p className={styles.branchMeta}>
                  <span className={styles.metaLabel}>Kode</span>{" "}
                  {branch.kodeCabang}
                </p>
                <p className={styles.branchAddress}>
                  {alamatLengkap(branch) || "Alamat belum diisi"}
                </p>
                <p className={styles.branchPhone}>
                  {branch.nomorTelepon || "Nomor telepon belum diisi"}
                </p>
                <p className={styles.branchStaff}>
                  {formatNumber(branch.jumlahPegawai)} pegawai
                </p>
                <div className={styles.branchActions}>
                  {canUpdate ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setFormTarget({ branch })}
                    >
                      Sunting
                    </button>
                  ) : null}
                  {branch.statusAktif ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => jadikanAktif(branch)}
                    >
                      Jadikan Cabang Aktif
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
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
        <BranchFormDialog
          branch={formTarget.branch}
          onClose={() => setFormTarget(null)}
          onSaved={handleSaved}
          onUnauthorized={redirectToLogin}
        />
      ) : null}
    </div>
  );
}
