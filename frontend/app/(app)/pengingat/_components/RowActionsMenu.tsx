"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "../pengingat.module.css";

export type RowAction = {
  key: string;
  label: string;
  onSelect: (trigger: HTMLButtonElement | null) => void;
};

type MenuPosition = {
  top: number;
  left: number;
};

type RowActionsMenuProps = {
  actions: RowAction[];
  label: string;
  nomorNota: string;
};

export default function RowActionsMenu({
  actions,
  label,
  nomorNota,
}: RowActionsMenuProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setPosition(null);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close(true);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    function updatePosition() {
      const button = buttonRef.current;
      const menu = menuRef.current;
      if (!button) return;
      const rect = button.getBoundingClientRect();
      const menuHeight = menu?.offsetHeight ?? 0;
      const menuWidth = menu?.offsetWidth ?? 200;
      const gap = 6;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp =
        menuHeight > 0 &&
        spaceBelow < menuHeight + gap &&
        rect.top > menuHeight + gap;
      const top = Math.max(
        8,
        openUp ? rect.top - menuHeight - gap : rect.bottom + gap,
      );
      const left = Math.min(
        Math.max(8, rect.right - menuWidth),
        window.innerWidth - menuWidth - 8,
      );
      setPosition({ top, left });
    }
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const firstItem = menuRef.current?.querySelector<HTMLButtonElement>(
      '[role="menuitem"]',
    );
    firstItem?.focus();
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={styles.dotsButton}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={actions.length === 0}
        onClick={() => {
          if (actions.length === 0) return;
          setOpen((previous) => !previous);
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>
      {open
        ? createPortal(
            <>
              <div
                className={styles.rowMenuBackdrop}
                aria-hidden="true"
                onClick={() => close(true)}
              />
              <div
                ref={menuRef}
                className={styles.rowMenu}
                role="menu"
                aria-label={`Aksi untuk ${nomorNota}`}
                style={{
                  top: position?.top ?? 0,
                  left: position?.left ?? 0,
                  visibility: position ? "visible" : "hidden",
                }}
              >
                {actions.map((action) => (
                  <button
                    key={action.key}
                    type="button"
                    role="menuitem"
                    className={styles.rowMenuItem}
                    onClick={() => {
                      close();
                      action.onSelect(buttonRef.current);
                    }}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}
