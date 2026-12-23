"use client";

import { useEffect, useMemo, useRef, useState } from "react";

// Ukuran halaman mengikuti lebar layar: mobile 5 baris, desktop sesuai
// argumen (bawaan 10). Dipakai juga pagination server Log Audit.
export function useResponsivePageSize(desktopPageSize = 10, mobilePageSize = 5) {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return isMobile ? Math.min(mobilePageSize, desktopPageSize) : desktopPageSize;
}

export function usePagination<T>(items: T[], pageSize = 10, resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const effectivePageSize = useResponsivePageSize(pageSize);
  const previousPageSize = useRef(effectivePageSize);
  // Saat ukuran halaman berubah karena lebar layar, jaga baris pertama
  // yang sedang terlihat tetap tampil, bukan lompat ke halaman kosong.
  useEffect(() => {
    const previous = previousPageSize.current;
    if (previous !== effectivePageSize) {
      previousPageSize.current = effectivePageSize;
      setPage((current) =>
        Math.floor(((current - 1) * previous) / effectivePageSize) + 1,
      );
    }
  }, [effectivePageSize]);
  const totalPages = Math.max(1, Math.ceil(items.length / effectivePageSize));
  useEffect(() => { setPage(1); }, [resetKey]);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(
    () => items.slice((safePage - 1) * effectivePageSize, safePage * effectivePageSize),
    [items, safePage, effectivePageSize],
  );
  return {
    pageItems,
    page: safePage,
    totalPages,
    total: items.length,
    start: items.length === 0 ? 0 : (safePage - 1) * effectivePageSize + 1,
    end: Math.min(items.length, safePage * effectivePageSize),
    setPage,
  };
}

type PaginationProps = {
  page: number;
  totalPages: number;
  total: number;
  start: number;
  end: number;
  onPageChange: (page: number) => void;
};

export default function Pagination({ page, totalPages, total, start, end, onPageChange }: PaginationProps) {
  if (totalPages <= 1) return null;
  return (
    <div className="pagination-bar">
      <span className="pagination-info">
        Menampilkan {start}–{end} dari {total.toLocaleString("id-ID")}
      </span>
      <div className="pagination-controls">
        <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          Sebelumnya
        </button>
        <span className="pagination-status">Halaman {page} dari {totalPages}</span>
        <button type="button" className="btn btn-secondary" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
          Berikutnya
        </button>
      </div>
    </div>
  );
}
