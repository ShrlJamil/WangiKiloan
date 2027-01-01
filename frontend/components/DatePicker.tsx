"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";

const MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];
const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];
const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const WEEKDAYS_LONG = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];

type DateParts = { year: number; month: number; day: number };
type View = "days" | "months" | "years";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dateKey({ year, month, day }: DateParts): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function parseDate(value?: string): DateParts | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  const parts = {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
  };
  const check = new Date(Date.UTC(parts.year, parts.month, parts.day));
  if (
    check.getUTCFullYear() !== parts.year ||
    check.getUTCMonth() !== parts.month ||
    check.getUTCDate() !== parts.day
  ) {
    return null;
  }
  return parts;
}

function parseTime(value?: string): { hour: string; minute: string } {
  const match = /T(\d{2}):(\d{2})/.exec(value ?? "");
  return match
    ? { hour: match[1], minute: match[2] }
    : { hour: "09", minute: "00" };
}

function todayJakarta(): DateParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month") - 1, day: get("day") };
}

function addDays(parts: DateParts, amount: number): DateParts {
  const date = new Date(Date.UTC(parts.year, parts.month, parts.day + amount));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
  };
}

function addMonths(parts: DateParts, amount: number): DateParts {
  const first = new Date(Date.UTC(parts.year, parts.month + amount, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return {
    year: first.getUTCFullYear(),
    month: first.getUTCMonth(),
    day: Math.min(parts.day, lastDay),
  };
}

function compareKey(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isDisabled(key: string, min?: string, max?: string): boolean {
  const minKey = parseDate(min) ? dateKey(parseDate(min)!) : "";
  const maxKey = parseDate(max) ? dateKey(parseDate(max)!) : "";
  return Boolean(
    (minKey && compareKey(key, minKey) < 0) ||
      (maxKey && compareKey(key, maxKey) > 0),
  );
}

function formatDisplay(value: string, includeTime: boolean): string {
  const parts = parseDate(value);
  if (!parts) return "";
  const date = `${parts.day} ${MONTHS_SHORT[parts.month]} ${parts.year}`;
  if (!includeTime) return date;
  const time = parseTime(value);
  return `${date}, ${time.hour}.${time.minute}`;
}

function formatLong(parts: DateParts): string {
  const weekday = (new Date(Date.UTC(parts.year, parts.month, parts.day)).getUTCDay() + 6) % 7;
  return `${WEEKDAYS_LONG[weekday]}, ${parts.day} ${MONTHS[parts.month]} ${parts.year}`;
}

// Kalender kustom pengganti input date dan datetime-local bawaan browser.
// Nilai yang dikirim ke pemanggil tetap ISO, YYYY-MM-DD atau
// YYYY-MM-DDTHH:mm, sama seperti nilai input bawaan sebelumnya.
export default function DatePicker({
  value,
  onChange,
  min,
  max,
  includeTime = false,
  clearable = false,
  required = false,
  disabled = false,
  id,
  className = "",
  placeholder,
  ariaLabel,
  ariaInvalid,
  ariaDescribedBy,
}: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  includeTime?: boolean;
  clearable?: boolean;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
}) {
  const popoverId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const selected = parseDate(value);
  const today = useMemo(todayJakarta, []);
  const todayKey = dateKey(today);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("days");
  const [visible, setVisible] = useState<DateParts>(selected ?? today);
  const [focused, setFocused] = useState<DateParts>(selected ?? today);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 320 });
  const [hour, setHour] = useState(() => parseTime(value).hour);
  const [minute, setMinute] = useState(() => parseTime(value).minute);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    const height = popoverRef.current?.offsetHeight ?? (includeTime ? 452 : 402);
    const left = Math.min(
      Math.max(12, rect.left),
      Math.max(12, window.innerWidth - width - 12),
    );
    const below = rect.bottom + 6;
    const top =
      below + height <= window.innerHeight - 12
        ? below
        : Math.max(12, rect.top - height - 6);
    setPosition({ top, left, width });
  }, [includeTime]);

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    setView("days");
    if (returnFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openCalendar = useCallback(() => {
    if (disabled) return;
    const initial = parseDate(value) ?? todayJakarta();
    const time = parseTime(value);
    setVisible(initial);
    setFocused(initial);
    setHour(time.hour);
    setMinute(time.minute);
    setView("days");
    setOpen(true);
  }, [disabled, value]);

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, view, includeTime, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      popoverRef.current
        ?.querySelector<HTMLButtonElement>(
          `[data-date="${dateKey(focused)}"]:not([disabled])`,
        )
        ?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
    // Fokus awal saja saat kalender dibuka. Perpindahan fokus berikutnya
    // ditangani handler keyboard supaya tombol navigasi tidak dicuri fokus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(event: MouseEvent | TouchEvent) {
      const target = event.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        close();
      }
    }
    function handleViewportChange() {
      updatePosition();
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [close, open, updatePosition]);

  function emit(parts: DateParts, nextHour = hour, nextMinute = minute) {
    const key = dateKey(parts);
    onChange(includeTime ? `${key}T${pad(Number(nextHour))}:${pad(Number(nextMinute))}` : key);
  }

  function selectDate(parts: DateParts) {
    if (isDisabled(dateKey(parts), min, max)) return;
    setFocused(parts);
    setVisible(parts);
    emit(parts);
    if (!includeTime) close(true);
  }

  function commitTime(nextHour: string, nextMinute: string) {
    const hourNumber = Number(nextHour);
    const minuteNumber = Number(nextMinute);
    if (
      nextHour.length !== 2 ||
      nextMinute.length !== 2 ||
      hourNumber < 0 ||
      hourNumber > 23 ||
      minuteNumber < 0 ||
      minuteNumber > 59
    ) {
      return;
    }
    if (selected) emit(selected, nextHour, nextMinute);
  }

  function normalizeTime() {
    const nextHour = pad(Math.min(23, Math.max(0, Number(hour) || 0)));
    const nextMinute = pad(Math.min(59, Math.max(0, Number(minute) || 0)));
    setHour(nextHour);
    setMinute(nextMinute);
    if (selected) emit(selected, nextHour, nextMinute);
    return { nextHour, nextMinute };
  }

  function moveFocus(next: DateParts) {
    setFocused(next);
    setVisible(next);
    window.requestAnimationFrame(() => {
      popoverRef.current
        ?.querySelector<HTMLButtonElement>(`[data-date="${dateKey(next)}"]`)
        ?.focus();
    });
  }

  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (!target.dataset.date) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectDate(focused);
      return;
    }
    let next: DateParts | null = null;
    if (event.key === "ArrowLeft") next = addDays(focused, -1);
    else if (event.key === "ArrowRight") next = addDays(focused, 1);
    else if (event.key === "ArrowUp") next = addDays(focused, -7);
    else if (event.key === "ArrowDown") next = addDays(focused, 7);
    else if (event.key === "Home") {
      const weekday =
        (new Date(Date.UTC(focused.year, focused.month, focused.day)).getUTCDay() + 6) % 7;
      next = addDays(focused, -weekday);
    } else if (event.key === "End") {
      const weekday =
        (new Date(Date.UTC(focused.year, focused.month, focused.day)).getUTCDay() + 6) % 7;
      next = addDays(focused, 6 - weekday);
    } else if (event.key === "PageUp") {
      next = addMonths(focused, event.shiftKey ? -12 : -1);
    } else if (event.key === "PageDown") {
      next = addMonths(focused, event.shiftKey ? 12 : 1);
    }
    if (next) {
      event.preventDefault();
      moveFocus(next);
    }
  }

  function handlePopoverKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      popoverRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const firstOfMonth = { year: visible.year, month: visible.month, day: 1 };
  const leading =
    (new Date(Date.UTC(visible.year, visible.month, 1)).getUTCDay() + 6) % 7;
  const gridStart = addDays(firstOfMonth, -leading);
  const days = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
  const decadeStart = Math.floor(visible.year / 10) * 10;
  const display = formatDisplay(value, includeTime);

  return (
    <div className="date-picker" ref={rootRef}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`date-picker-trigger ${className}`.trim()}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={ariaDescribedBy}
        aria-required={required || undefined}
        onClick={() => (open ? close() : openCalendar())}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            close(true);
          } else if (!open && event.key === "ArrowDown") {
            event.preventDefault();
            openCalendar();
          }
        }}
      >
        <span className={display ? "date-picker-value" : "date-picker-placeholder"}>
          {display || placeholder || (includeTime ? "Pilih tanggal dan jam" : "Pilih tanggal")}
        </span>
        <span className="date-picker-icon" aria-hidden="true">
          <Icon name="calendar-check" size={17} />
        </span>
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              id={popoverId}
              className="date-picker-popover"
              role="dialog"
              aria-label={includeTime ? "Pilih tanggal dan jam" : "Pilih tanggal"}
              style={{ top: position.top, left: position.left, width: position.width }}
              onKeyDown={handlePopoverKeyDown}
            >
              <div className="date-picker-header">
                <button
                  type="button"
                  className="date-picker-nav"
                  aria-label={
                    view === "days"
                      ? "Bulan sebelumnya"
                      : view === "months"
                        ? "Tahun sebelumnya"
                        : "Sepuluh tahun sebelumnya"
                  }
                  onClick={() => {
                    const amount = view === "days" ? -1 : view === "months" ? -12 : -120;
                    const next = addMonths(visible, amount);
                    setVisible(next);
                    setFocused((current) => addMonths(current, amount));
                  }}
                >
                  <Icon name="chevron-left" size={17} />
                </button>
                <button
                  type="button"
                  className="date-picker-title"
                  aria-label={
                    view === "days"
                      ? "Pilih bulan dan tahun"
                      : view === "months"
                        ? "Pilih tahun"
                        : "Kembali ke tanggal"
                  }
                  onClick={() =>
                    setView(view === "days" ? "months" : view === "months" ? "years" : "days")
                  }
                >
                  {view === "days"
                    ? `${MONTHS[visible.month]} ${visible.year}`
                    : view === "months"
                      ? visible.year
                      : `${decadeStart} sampai ${decadeStart + 9}`}
                </button>
                <button
                  type="button"
                  className="date-picker-nav date-picker-nav-next"
                  aria-label={
                    view === "days"
                      ? "Bulan berikutnya"
                      : view === "months"
                        ? "Tahun berikutnya"
                        : "Sepuluh tahun berikutnya"
                  }
                  onClick={() => {
                    const amount = view === "days" ? 1 : view === "months" ? 12 : 120;
                    const next = addMonths(visible, amount);
                    setVisible(next);
                    setFocused((current) => addMonths(current, amount));
                  }}
                >
                  <Icon name="chevron-left" size={17} />
                </button>
              </div>

              {view === "days" ? (
                <>
                  <div className="date-picker-weekdays" aria-hidden="true">
                    {WEEKDAYS.map((day) => (
                      <span key={day}>{day}</span>
                    ))}
                  </div>
                  <div
                    className="date-picker-grid"
                    role="grid"
                    aria-label={`${MONTHS[visible.month]} ${visible.year}`}
                    onKeyDown={handleGridKeyDown}
                  >
                    {days.map((parts) => {
                      const key = dateKey(parts);
                      const outside = parts.month !== visible.month;
                      const dayDisabled = isDisabled(key, min, max);
                      const isSelected = selected ? dateKey(selected) === key : false;
                      return (
                        <button
                          key={key}
                          type="button"
                          data-date={key}
                          className={[
                            "date-picker-day",
                            outside ? "outside" : "",
                            key === todayKey ? "today" : "",
                            isSelected ? "selected" : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          disabled={dayDisabled}
                          tabIndex={dateKey(focused) === key ? 0 : -1}
                          aria-label={formatLong(parts)}
                          aria-current={key === todayKey ? "date" : undefined}
                          aria-pressed={isSelected}
                          onFocus={() => setFocused(parts)}
                          onClick={() => selectDate(parts)}
                        >
                          {parts.day}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : view === "months" ? (
                <div className="date-picker-months" aria-label={`Bulan pada ${visible.year}`}>
                  {MONTHS_SHORT.map((month, index) => (
                    <button
                      key={month}
                      type="button"
                      className={index === visible.month ? "selected" : ""}
                      aria-pressed={index === visible.month}
                      onClick={() => {
                        const next = { ...visible, month: index };
                        setVisible(next);
                        setFocused((current) => ({ ...current, year: visible.year, month: index }));
                        setView("days");
                      }}
                    >
                      {month}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="date-picker-years" aria-label="Pilih tahun">
                  {Array.from({ length: 12 }, (_, index) => decadeStart - 1 + index).map(
                    (year) => (
                      <button
                        key={year}
                        type="button"
                        className={year === visible.year ? "selected" : ""}
                        aria-pressed={year === visible.year}
                        onClick={() => {
                          setVisible((current) => ({ ...current, year }));
                          setFocused((current) => ({ ...current, year }));
                          setView("months");
                        }}
                      >
                        {year}
                      </button>
                    ),
                  )}
                </div>
              )}

              {includeTime ? (
                <div className="date-picker-time">
                  <span>Jam</span>
                  <div className="date-picker-time-fields">
                    <input
                      aria-label="Jam"
                      inputMode="numeric"
                      maxLength={2}
                      value={hour}
                      onChange={(event) => {
                        const next = event.target.value.replace(/\D/g, "").slice(0, 2);
                        setHour(next);
                        commitTime(next, minute);
                      }}
                      onBlur={normalizeTime}
                    />
                    <span aria-hidden="true">.</span>
                    <input
                      aria-label="Menit"
                      inputMode="numeric"
                      maxLength={2}
                      value={minute}
                      onChange={(event) => {
                        const next = event.target.value.replace(/\D/g, "").slice(0, 2);
                        setMinute(next);
                        commitTime(hour, next);
                      }}
                      onBlur={normalizeTime}
                    />
                  </div>
                </div>
              ) : null}

              <div className="date-picker-footer">
                <button
                  type="button"
                  className="date-picker-text-button"
                  disabled={isDisabled(todayKey, min, max)}
                  onClick={() => selectDate(today)}
                >
                  Hari ini
                </button>
                <div className="date-picker-footer-actions">
                  {clearable && value ? (
                    <button
                      type="button"
                      className="date-picker-text-button danger"
                      onClick={() => {
                        onChange("");
                        close(true);
                      }}
                    >
                      Hapus
                    </button>
                  ) : null}
                  {includeTime ? (
                    <button
                      type="button"
                      className="date-picker-done"
                      onClick={() => {
                        const { nextHour, nextMinute } = normalizeTime();
                        if (!selected) emit(focused, nextHour, nextMinute);
                        close(true);
                      }}
                    >
                      Selesai
                    </button>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
