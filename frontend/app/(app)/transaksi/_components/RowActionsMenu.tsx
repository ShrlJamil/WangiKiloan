"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "../transaksi.module.css";

export type RowAction = { key: string; label: string; onSelect: () => void };

export default function RowActionsMenu({ actions, label }: { actions: RowAction[]; label: string }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false); setPos(null); if (restoreFocus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") close(true); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    function update() {
      const b = buttonRef.current; const m = menuRef.current; if (!b) return;
      const rect = b.getBoundingClientRect();
      const mh = m?.offsetHeight ?? 0; const mw = m?.offsetWidth ?? 200; const gap = 6;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = mh > 0 && spaceBelow < mh + gap && rect.top > mh + gap;
      const top = Math.max(8, openUp ? rect.top - mh - gap : rect.bottom + gap);
      const left = Math.min(Math.max(8, rect.right - mw), window.innerWidth - mw - 8);
      setPos({ top, left });
    }
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [open]);

  return (
    <>
      <button ref={buttonRef} type="button" className={styles.dotsButton} aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={actions.length === 0}
        onClick={() => { if (actions.length === 0) return; setOpen((p) => !p); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
      </button>
      {open ? createPortal(
        <>
          <div className={styles.rowMenuBackdrop} aria-hidden="true" onClick={() => close(true)} />
          <div ref={menuRef} className={styles.rowMenu} role="menu" style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? "visible" : "hidden" }}>
            {actions.map((a) => (
              <button key={a.key} type="button" role="menuitem" className={styles.rowMenuItem} onClick={() => { close(); a.onSelect(); }}>{a.label}</button>
            ))}
          </div>
        </>,
        document.body,
      ) : null}
    </>
  );
}
