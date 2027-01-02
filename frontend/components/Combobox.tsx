"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Icon from "./Icon";

export type ComboboxOption = {
  value: string;
  label: string;
  description?: string;
  searchText?: string;
};

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Combobox gaya Select2: satu field untuk mengetik pencarian sekaligus
// memilih hasil, pengganti pola input cari terpisah plus Dropdown.
export default function Combobox({
  label,
  required = false,
  value,
  options,
  onSelect,
  placeholder = "Ketik untuk mencari",
  emptyText = "Tidak ada hasil yang cocok",
  emptyActionLabel,
  onEmptyAction,
  disabled = false,
}: {
  label: string;
  required?: boolean;
  value: string;
  options: ComboboxOption[];
  onSelect: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  emptyActionLabel?: string;
  onEmptyAction?: (query: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value);

  const filtered = useMemo(() => {
    const needle = normalize(query);
    // Saat field baru dibuka isinya nama terpilih yang terseleksi penuh,
    // jadi daftar tetap menampilkan semua pilihan sampai pengguna mengetik.
    if (!needle || (selected && needle === normalize(selected.label))) return options;
    const digits = query.replace(/[^0-9]/g, "");
    return options.filter((option) => {
      const haystack = normalize(
        `${option.label} ${option.description ?? ""} ${option.searchText ?? ""}`,
      );
      if (haystack.includes(needle)) return true;
      return digits.length >= 3 && haystack.replace(/[^0-9]/g, "").includes(digits);
    });
  }, [options, query, selected]);

  useEffect(() => {
    if (!open) setQuery(selected?.label ?? "");
  }, [open, selected]);

  useEffect(() => {
    if (!open) return;
    const selectedIndex = filtered.findIndex((option) => option.value === value);
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
    // Hanya saat daftar dibuka, bukan tiap ketikan menyaring ulang.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) setHighlightedIndex((index) => Math.min(index, Math.max(0, filtered.length - 1)));
  }, [filtered.length, open]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${highlightedIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [highlightedIndex, open]);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  function openList(selectText = false) {
    if (disabled) return;
    setQuery(selected?.label ?? query);
    setOpen(true);
    if (selectText) {
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }

  function choose(option: ComboboxOption) {
    onSelect(option.value);
    setQuery(option.label);
    setOpen(false);
    inputRef.current?.focus();
  }

  function runEmptyAction() {
    if (!emptyActionLabel || !onEmptyAction) return;
    const pencarian = query.trim();
    setOpen(false);
    onEmptyAction(pencarian);
  }

  function clear() {
    onSelect("");
    setQuery("");
    setOpen(true);
    inputRef.current?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setQuery(selected?.label ?? "");
      }
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      if (filtered.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlightedIndex((index) =>
        Math.min(filtered.length - 1, Math.max(0, index + step)),
      );
      return;
    }
    if (event.key === "Enter" && open) {
      event.preventDefault();
      const option = filtered[highlightedIndex];
      if (option) choose(option);
      else runEmptyAction();
    }
  }

  const activeId = !open
    ? undefined
    : filtered[highlightedIndex]
      ? `${listId}-option-${highlightedIndex}`
      : emptyActionLabel && onEmptyAction
        ? `${listId}-empty-action`
        : undefined;

  return (
    <div className="combobox" ref={containerRef}>
      <span className="dropdown-label" id={`${listId}-label`}>
        {label}
        {required ? <span className="combobox-required"> *</span> : null}
      </span>
      <div className={`combobox-control${open ? " open" : ""}${disabled ? " disabled" : ""}`}>
        <span className="combobox-search-icon" aria-hidden="true">
          <Icon name="search" size={17} />
        </span>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-labelledby={`${listId}-label`}
          aria-autocomplete="list"
          autoComplete="off"
          value={query}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={() => openList(true)}
          onClick={() => {
            if (!open) openList(true);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
        />
        {value || query ? (
          <button
            type="button"
            className="combobox-clear"
            aria-label={`Hapus pilihan ${label.toLowerCase()}`}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={clear}
          >
            <Icon name="x" size={15} />
          </button>
        ) : null}
        <button
          type="button"
          className="combobox-toggle"
          aria-label={open ? `Tutup daftar ${label.toLowerCase()}` : `Buka daftar ${label.toLowerCase()}`}
          aria-expanded={open}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) setOpen(false);
            else {
              inputRef.current?.focus();
              openList(true);
            }
          }}
        >
          <span className={`dropdown-chevron${open ? " open" : ""}`} aria-hidden="true">
            <Icon name="chevron-down" size={16} />
          </span>
        </button>
      </div>
      {open ? (
        <ul className="combobox-list" role="listbox" id={listId} ref={listRef} aria-label={label}>
          {filtered.length === 0 ? (
            <>
              <li className="combobox-empty" role="option" aria-selected="false" aria-disabled="true">
                {emptyText}
              </li>
              {emptyActionLabel && onEmptyAction ? (
                <li
                  id={`${listId}-empty-action`}
                  data-index={0}
                  role="option"
                  aria-selected="false"
                  className="combobox-item combobox-empty-action highlighted"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={runEmptyAction}
                >
                  <span className="combobox-empty-action-icon" aria-hidden="true">
                    <Icon name="plus" size={16} />
                  </span>
                  <span className="combobox-item-text">
                    <span className="combobox-item-label">{emptyActionLabel}</span>
                    {query.trim() ? (
                      <span className="combobox-item-description">“{query.trim()}” belum terdaftar</span>
                    ) : null}
                  </span>
                </li>
              ) : null}
            </>
          ) : (
            filtered.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-option-${index}`}
                data-index={index}
                role="option"
                aria-selected={option.value === value}
                className={`combobox-item${option.value === value ? " selected" : ""}${index === highlightedIndex ? " highlighted" : ""}`}
                onMouseEnter={() => setHighlightedIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
              >
                <span className="combobox-item-text">
                  <span className="combobox-item-label">{option.label}</span>
                  {option.description ? (
                    <span className="combobox-item-description">{option.description}</span>
                  ) : null}
                </span>
                {option.value === value ? (
                  <span className="dropdown-check" aria-hidden="true">
                    <Icon name="check" size={15} />
                  </span>
                ) : null}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
