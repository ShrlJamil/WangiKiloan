"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "../pengaturan.module.css";

type QrisPrintData = {
  tersedia: boolean;
  namaGerai: string;
  logoGerai: string;
  gambarQris: string;
  namaBank: string;
  nomorRekening: string;
  atasNamaRekening: string;
  cabang: {
    namaCabang: string;
    alamat: string;
    nomorTelepon: string;
  } | null;
};

// Dialog Cetak QRIS statis manual. Data diambil dari
// GET /api/settings/qris-print, lembar cetaknya memakai pola
// print-area yang sudah ada supaya hanya lembar ini yang tercetak.
export default function QrisPrintDialog({
  onClose,
  onUnauthorized,
}: {
  onClose: () => void;
  onUnauthorized: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<QrisPrintData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    panelRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/proxy/settings/qris-print", {
          cache: "no-store",
        });
        if (response.status === 401) {
          onUnauthorized();
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as Partial<
          QrisPrintData
        > & { pesan?: string };
        if (cancelled) return;
        if (!response.ok) {
          setError(payload.pesan || "Data cetak QRIS belum bisa dimuat.");
          return;
        }
        setData({
          tersedia: Boolean(payload.tersedia && payload.gambarQris),
          namaGerai: payload.namaGerai?.trim() || "WangiKiloan",
          logoGerai: payload.logoGerai ?? "",
          gambarQris: payload.gambarQris ?? "",
          namaBank: payload.namaBank ?? "",
          nomorRekening: payload.nomorRekening ?? "",
          atasNamaRekening: payload.atasNamaRekening ?? "",
          cabang: payload.cabang ?? null,
        });
      } catch {
        if (!cancelled) {
          setError("Server belum bisa dihubungi. Coba lagi.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [onUnauthorized]);

  if (typeof document === "undefined") return null;

  const branchLine = data?.cabang
    ? [data.cabang.namaCabang, data.cabang.alamat, data.cabang.nomorTelepon]
        .filter((part) => part && part.trim())
        .join("\n")
    : "";
  const transferLine = data
    ? [
        data.namaBank,
        data.nomorRekening,
        data.atasNamaRekening ? `a.n. ${data.atasNamaRekening}` : "",
      ]
        .filter((part) => part && part.trim())
        .join("\n")
    : "";

  return createPortal(
    <div className={`${styles.dialogLayer} dialog-layer`}>
      <div
        className={`${styles.dialogBackdrop} dialog-backdrop`}
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        className={`${styles.dialog} dialog-panel`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className={`${styles.dialogHeader} dialog-header`}>
          <h2 id={titleId} className={styles.dialogTitle}>
            Cetak QRIS
          </h2>
          <button
            type="button"
            className={styles.closeButton}
            aria-label="Tutup"
            onClick={onClose}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>
        <div className={`${styles.dialogBody} dialog-body`}>
          {loading ? (
            <p className={styles.stateText} role="status">
              Memuat data cetak QRIS...
            </p>
          ) : error ? (
            <p className={styles.errorText} role="alert">
              {error}
            </p>
          ) : data && !data.tersedia ? (
            <p className={styles.stateText} role="alert">
              Gambar QRIS belum diunggah. Unggah gambar QRIS terlebih dahulu
              pada kartu QRIS, lalu cetak dari sini.
            </p>
          ) : data ? (
            <div className="print-area">
              <div className={styles.qrisSheet}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className={styles.qrisLogo}
                  src={data.logoGerai || "/logo.svg"}
                  alt=""
                  onError={(event) => {
                    event.currentTarget.src = "/logo.svg";
                  }}
                />
                <p className={styles.qrisStoreName}>{data.namaGerai}</p>
                {branchLine ? (
                  <p className={styles.qrisBranch} style={{ whiteSpace: "pre-line" }}>
                    {branchLine}
                  </p>
                ) : null}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className={styles.qrisImage}
                  src={data.gambarQris}
                  alt={`Kode QRIS ${data.namaGerai}`}
                />
                <p className={styles.qrisCaption}>Pindai untuk membayar</p>
                {transferLine ? (
                  <p
                    className={styles.qrisTransfer}
                    style={{ whiteSpace: "pre-line" }}
                  >
                    {transferLine}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        <footer className={`${styles.dialogFooter} dialog-footer`}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Tutup
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || !data?.tersedia}
            onClick={() => window.print()}
          >
            Cetak
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
