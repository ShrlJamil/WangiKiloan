"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "../transaksi.module.css";

type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  dismissible?: boolean;
  wide?: boolean;
};

export default function Dialog({ title, onClose, children, footer, dismissible = true, wide = false }: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape" && dismissible) onClose(); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dismissible, onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className={`${styles.dialogLayer} dialog-layer`}>
      <div className={`${styles.dialogBackdrop} dialog-backdrop`} aria-hidden="true" onClick={() => { if (dismissible) onClose(); }} />
      <div ref={panelRef} className={`${styles.dialog}${wide ? ` ${styles.dialogWide}` : ""} dialog-panel`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <header className={`${styles.dialogHeader} dialog-header`}>
          <h2 id={titleId} className={styles.dialogTitle}>{title}</h2>
          <button type="button" className={styles.closeButton} aria-label="Tutup" onClick={onClose} disabled={!dismissible}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>
        <div className={`${styles.dialogBody} dialog-body`}>{children}</div>
        {footer ? <footer className={`${styles.dialogFooter} dialog-footer`}>{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}
