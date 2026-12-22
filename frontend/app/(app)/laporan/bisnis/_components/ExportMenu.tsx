"use client";

import { useEffect, useState } from "react";
import styles from "../laporan-bisnis.module.css";

export type ExportFormat = "pdf" | "xlsx";

// Tombol utama halaman dengan menu format; tidak memakai titik tiga baris
// karena aksinya milik halaman, bukan baris tabel.
export default function ExportMenu({
  onExport,
  exporting,
}: {
  onExport: (format: ExportFormat) => void;
  exporting: ExportFormat | null;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <div className={styles.exportWrap}>
      <button
        type="button"
        className="btn btn-primary"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={exporting !== null}
        onClick={() => setOpen((previous) => !previous)}
      >
        {exporting ? "Mengekspor..." : "Ekspor Laporan"}
      </button>
      {open ? (
        <>
          <button
            type="button"
            className={styles.menuBackdrop}
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setOpen(false)}
          />
          <div className={styles.exportMenu} role="menu" aria-label="Format ekspor">
            <button
              type="button"
              role="menuitem"
              className={styles.exportMenuItem}
              onClick={() => {
                setOpen(false);
                onExport("pdf");
              }}
            >
              PDF
            </button>
            <button
              type="button"
              role="menuitem"
              className={styles.exportMenuItem}
              onClick={() => {
                setOpen(false);
                onExport("xlsx");
              }}
            >
              Excel (XLSX)
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
