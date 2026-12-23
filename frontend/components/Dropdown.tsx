"use client";

import { useEffect, useId, useRef, useState } from "react";
import Icon from "./Icon";

export type DropdownOption = { value: string; label: string };

// Dropdown options kustom pengganti select bawaan, daftar pilihannya
// distyling selaras kartu. Pakai ini di halaman lain, jangan select polos.
export default function Dropdown({
  label,
  value,
  options,
  onSelect,
  disabled = false,
}: {
  label: string;
  value: string;
  options: DropdownOption[];
  onSelect: (value: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const selected = options.find((p) => p.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    setHighlightedIndex(Math.max(0, options.findIndex((p) => p.value === value)));
    const handleOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open, value, options]);

  function select(p: DropdownOption) {
    onSelect(p.value);
    setOpen(false);
    buttonRef.current?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((s) => Math.min(options.length - 1, s + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((s) => Math.max(0, s - 1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (options[highlightedIndex]) select(options[highlightedIndex]);
    }
  }

  return (
    <div className="dropdown" ref={containerRef}>
      <span className="dropdown-label" id={`${listId}-label`}>
        {label}
      </span>
      <button
        ref={buttonRef}
        type="button"
        className="dropdown-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={`${listId}-label`}
        disabled={disabled}
        onClick={() => setOpen((t) => !t)}
        onKeyDown={handleKeyDown}
      >
        <span className="dropdown-value">{selected?.label ?? ""}</span>
        <span
          className={`dropdown-chevron${open ? " open" : ""}`}
          aria-hidden="true"
        >
          <Icon name="chevron-down" size={16} />
        </span>
      </button>
      {open && (
        <ul className="dropdown-list" role="listbox" id={listId} aria-label={label}>
          {options.map((p, i) => (
            <li
              key={p.value}
              role="option"
              aria-selected={p.value === value}
              className={`dropdown-item${p.value === value ? " selected" : ""}${i === highlightedIndex ? " highlighted" : ""}`}
              onMouseEnter={() => setHighlightedIndex(i)}
              onClick={() => select(p)}
            >
              <span>{p.label}</span>
              {p.value === value && (
                <span className="dropdown-check" aria-hidden="true">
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
