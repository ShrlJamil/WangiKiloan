"use client";

import { useEffect, useId, useRef, useState } from "react";
import Ikon from "./Ikon";

export type PilihanDropdown = { nilai: string; label: string };

// Dropdown pilihan kustom pengganti select bawaan, daftar pilihannya
// distyling selaras kartu. Pakai ini di halaman lain, jangan select polos.
export default function Dropdown({
  label,
  nilai,
  pilihan,
  onPilih,
}: {
  label: string;
  nilai: string;
  pilihan: PilihanDropdown[];
  onPilih: (nilai: string) => void;
}) {
  const [terbuka, setTerbuka] = useState(false);
  const [sorot, setSorot] = useState(0);
  const wadahRef = useRef<HTMLDivElement>(null);
  const tombolRef = useRef<HTMLButtonElement>(null);
  const idDaftar = useId();
  const terpilih = pilihan.find((p) => p.nilai === nilai) ?? pilihan[0];

  useEffect(() => {
    if (!terbuka) return;
    setSorot(Math.max(0, pilihan.findIndex((p) => p.nilai === nilai)));
    const klikLuar = (event: MouseEvent) => {
      if (!wadahRef.current?.contains(event.target as Node)) setTerbuka(false);
    };
    document.addEventListener("mousedown", klikLuar);
    return () => document.removeEventListener("mousedown", klikLuar);
  }, [terbuka, nilai, pilihan]);

  function pilih(p: PilihanDropdown) {
    onPilih(p.nilai);
    setTerbuka(false);
    tombolRef.current?.focus();
  }

  function tombolKeyboard(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      setTerbuka(false);
      return;
    }
    if (!terbuka && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setTerbuka(true);
      return;
    }
    if (!terbuka) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSorot((s) => Math.min(pilihan.length - 1, s + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSorot((s) => Math.max(0, s - 1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (pilihan[sorot]) pilih(pilihan[sorot]);
    }
  }

  return (
    <div className="dropdown" ref={wadahRef}>
      <span className="dropdown-label" id={`${idDaftar}-label`}>
        {label}
      </span>
      <button
        ref={tombolRef}
        type="button"
        className="dropdown-tombol"
        aria-haspopup="listbox"
        aria-expanded={terbuka}
        aria-controls={idDaftar}
        aria-labelledby={`${idDaftar}-label`}
        onClick={() => setTerbuka((t) => !t)}
        onKeyDown={tombolKeyboard}
      >
        <span className="dropdown-nilai">{terpilih?.label ?? ""}</span>
        <span
          className={`dropdown-chevron${terbuka ? " terbuka" : ""}`}
          aria-hidden="true"
        >
          <Ikon nama="chevron-down" ukuran={16} />
        </span>
      </button>
      {terbuka && (
        <ul className="dropdown-daftar" role="listbox" id={idDaftar} aria-label={label}>
          {pilihan.map((p, i) => (
            <li
              key={p.nilai}
              role="option"
              aria-selected={p.nilai === nilai}
              className={`dropdown-item${p.nilai === nilai ? " terpilih" : ""}${i === sorot ? " sorot" : ""}`}
              onMouseEnter={() => setSorot(i)}
              onClick={() => pilih(p)}
            >
              <span>{p.label}</span>
              {p.nilai === nilai && (
                <span className="dropdown-centang" aria-hidden="true">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m4 12.5 5 5L20 6.5" />
                  </svg>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
