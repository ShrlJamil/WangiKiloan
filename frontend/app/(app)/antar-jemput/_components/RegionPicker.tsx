"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Dropdown from "../../../../components/Dropdown";
import type { WilayahItem, WilayahResponse } from "./types";
import styles from "../antarjemput.module.css";

type RegionPickerProps = {
  defaultDesaKode: string;
  onChange: (desaKode: string) => void;
  onUnauthorized: () => void;
};

function withPlaceholder(items: WilayahItem[], label: string) {
  return [
    { value: "", label },
    ...items.map((item) => ({ value: item.kode, label: item.nama })),
  ];
}

class WilayahUnauthorizedError extends Error {}

async function fetchWilayah(induk: string): Promise<{
  provinsiKode: string;
  provinsiNama: string;
  data: WilayahItem[];
}> {
  const query = induk ? `?induk=${encodeURIComponent(induk)}` : "";
  const response = await fetch(`/api/proxy/wilayah${query}`, { cache: "no-store" });
  if (response.status === 401) throw new WilayahUnauthorizedError();
  const payload = (await response.json().catch(() => ({}))) as WilayahResponse & {
    pesan?: string;
  };
  if (!response.ok) {
    throw new Error(payload.pesan || "Data wilayah belum bisa dimuat.");
  }
  return {
    provinsiKode: payload.provinsiKode ?? "",
    provinsiNama: payload.provinsiNama ?? "",
    data: Array.isArray(payload.data) ? payload.data : [],
  };
}

// Rantai pilihan wilayah dari kabupaten/kota sampai desa/kelurahan.
// Provinsi mengikuti alamat cabang pusat, tampil muted dan tidak dipilih.
export default function RegionPicker({
  defaultDesaKode,
  onChange,
  onUnauthorized,
}: RegionPickerProps) {
  const [provinsiNama, setProvinsiNama] = useState("");
  const [kabupatenOptions, setKabupatenOptions] = useState<WilayahItem[]>([]);
  const [kecamatanOptions, setKecamatanOptions] = useState<WilayahItem[]>([]);
  const [desaOptions, setDesaOptions] = useState<WilayahItem[]>([]);
  const [kabupaten, setKabupaten] = useState("");
  const [kecamatan, setKecamatan] = useState("");
  const [desa, setDesa] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const seqRef = useRef(0);
  const unauthorizedRef = useRef(onUnauthorized);

  useEffect(() => {
    unauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  useEffect(() => {
    const seq = ++seqRef.current;
    let cancelled = false;

    async function init() {
      setLoading(true);
      setError("");
      try {
        const level1 = await fetchWilayah("");
        if (cancelled || seqRef.current !== seq) return;
        setProvinsiNama(level1.provinsiNama);
        setKabupatenOptions(level1.data);
        if (defaultDesaKode) {
          const parts = defaultDesaKode.split(".");
          const kabupatenKode = parts.slice(0, 2).join(".");
          const kecamatanKode = parts.slice(0, 3).join(".");
          setKabupaten(kabupatenKode);
          setKecamatan(kecamatanKode);
          setDesa(defaultDesaKode);
          const level2 = await fetchWilayah(kabupatenKode);
          if (cancelled || seqRef.current !== seq) return;
          setKecamatanOptions(level2.data);
          const level3 = await fetchWilayah(kecamatanKode);
          if (cancelled || seqRef.current !== seq) return;
          setDesaOptions(level3.data);
        }
      } catch (cause) {
        if (cancelled || seqRef.current !== seq) return;
        if (cause instanceof WilayahUnauthorizedError) {
          unauthorizedRef.current();
          return;
        }
        setError(cause instanceof Error ? cause.message : "Data wilayah belum bisa dimuat.");
      } finally {
        if (!cancelled && seqRef.current === seq) setLoading(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [defaultDesaKode]);

  const pilihKabupaten = useCallback(
    async (kode: string) => {
      const seq = ++seqRef.current;
      setKabupaten(kode);
      setKecamatan("");
      setDesa("");
      setKecamatanOptions([]);
      setDesaOptions([]);
      onChange("");
      if (!kode) return;
      setLoading(true);
      setError("");
      try {
        const result = await fetchWilayah(kode);
        if (seqRef.current !== seq) return;
        setKecamatanOptions(result.data);
      } catch (cause) {
        if (seqRef.current !== seq) return;
        if (cause instanceof WilayahUnauthorizedError) {
          unauthorizedRef.current();
          return;
        }
        setError(cause instanceof Error ? cause.message : "Data wilayah belum bisa dimuat.");
      } finally {
        if (seqRef.current === seq) setLoading(false);
      }
    },
    [onChange],
  );

  const pilihKecamatan = useCallback(
    async (kode: string) => {
      const seq = ++seqRef.current;
      setKecamatan(kode);
      setDesa("");
      setDesaOptions([]);
      onChange("");
      if (!kode) return;
      setLoading(true);
      setError("");
      try {
        const result = await fetchWilayah(kode);
        if (seqRef.current !== seq) return;
        setDesaOptions(result.data);
      } catch (cause) {
        if (seqRef.current !== seq) return;
        if (cause instanceof WilayahUnauthorizedError) {
          unauthorizedRef.current();
          return;
        }
        setError(cause instanceof Error ? cause.message : "Data wilayah belum bisa dimuat.");
      } finally {
        if (seqRef.current === seq) setLoading(false);
      }
    },
    [onChange],
  );

  function pilihDesa(kode: string) {
    setDesa(kode);
    onChange(kode);
  }

  return (
    <div className={styles.wilayahGrid}>
      <div className={styles.lockedField}>
        <span className={styles.fieldLabel}>Provinsi</span>
        <span className={styles.lockedValue} aria-readonly="true">{provinsiNama || "Memuat provinsi..."}</span>
      </div>
      <div className={styles.fieldRow}>
        <Dropdown
          label="Kabupaten atau Kota"
          value={kabupaten}
          options={withPlaceholder(kabupatenOptions, "Pilih kabupaten atau kota")}
          onSelect={(value) => void pilihKabupaten(value)}
        />
        {kabupaten ? (
          <Dropdown
            label="Kecamatan"
            value={kecamatan}
            options={withPlaceholder(kecamatanOptions, "Pilih kecamatan")}
            onSelect={(value) => void pilihKecamatan(value)}
          />
        ) : null}
      </div>
      {kecamatan ? (
        <Dropdown
          label="Desa atau Kelurahan"
          value={desa}
          options={withPlaceholder(desaOptions, "Pilih desa atau kelurahan")}
          onSelect={pilihDesa}
        />
      ) : null}
      {loading ? <p className={styles.formHint}>Memuat data wilayah...</p> : null}
      {error ? (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
