"use client";

// Checkbox kustom pengganti tampilan bawaan HTML. Input aslinya tetap
// dipakai supaya keyboard, fokus, dan pembaca layar berjalan normal.
export default function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
  ariaLabel,
  className = "",
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <label className={`checkbox${disabled ? " disabled" : ""}${className ? ` ${className}` : ""}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="checkbox-box" aria-hidden="true">
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m4 12.5 5 5L20 6.5" />
        </svg>
      </span>
      <span className="checkbox-label">{label}</span>
    </label>
  );
}
