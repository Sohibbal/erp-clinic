'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const MONTHS_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const DAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function toISO(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseISO(value?: string): { year: number; month: number; day: number } | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function formatDateShortID(value?: string): string {
  const p = parseISO(value);
  if (!p) return '';
  return `${p.day} ${MONTHS_SHORT_ID[p.month]} ${p.year}`;
}

interface PopoverCoords {
  top: number;
  left: number;
  openUp: boolean;
}

interface AppDatePickerProps {
  value: string; // YYYY-MM-DD or ''
  onChange: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
  disabled?: boolean;
  variant?: 'field' | 'icon';
  align?: 'left' | 'right';
  minYear?: number;
  maxYear?: number;
  active?: boolean;
  title?: string;
  className?: string;
}

/**
 * Modern Sunrise-themed calendar picker rendered via React Portal (`position: fixed`
 * on `document.body`) so it overlays cleanly without ever causing scrollbars inside
 * parent cards or modals.
 */
export function AppDatePicker({
  value,
  onChange,
  placeholder = 'Pilih tanggal',
  clearable = true,
  disabled = false,
  variant = 'field',
  align = 'left',
  minYear = 1940,
  maxYear,
  active = false,
  title,
  className = '',
}: AppDatePickerProps) {
  const today = useMemo(() => new Date(), []);
  const todayISO = toISO(today.getFullYear(), today.getMonth(), today.getDate());
  const effectiveMaxYear = maxYear ?? today.getFullYear() + 10;

  const parsed = parseISO(value);
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const [viewYear, setViewYear] = useState(parsed?.year ?? today.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.getMonth());
  const [showYearPicker, setShowYearPicker] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const popWidth = 280;
    const gap = 8;
    const margin = 12;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < 330 && spaceAbove > spaceBelow;

    let left = align === 'right' ? rect.right - popWidth : rect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - popWidth - margin));

    setCoords({
      top: openUp ? rect.top - gap : rect.bottom + gap,
      left,
      openUp,
    });
  }, [align]);

  useEffect(() => {
    if (!isOpen) return;
    const p = parseISO(value);
    setViewYear(p?.year ?? today.getFullYear());
    setViewMonth(p?.month ?? today.getMonth());
    setShowYearPicker(false);
    updatePosition();

    const handleScrollOrResize = (e: Event) => {
      if (e.target && popoverRef.current?.contains(e.target as Node)) return;
      updatePosition();
    };
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, value, today, updatePosition]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setIsOpen(false);
        setShowYearPicker(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape' && isOpen) {
        e.stopPropagation();
        setIsOpen(false);
        setShowYearPicker(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay(); // 0=Sun..6=Sat
    const mondayOffset = firstDay === 0 ? 6 : firstDay - 1;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: ({ day: number; iso: string } | null)[] = [];
    for (let i = 0; i < mondayOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, iso: toISO(viewYear, viewMonth, d) });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const yearsList = useMemo(() => {
    const arr: number[] = [];
    for (let y = effectiveMaxYear; y >= minYear; y--) arr.push(y);
    return arr;
  }, [minYear, effectiveMaxYear]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => Math.max(minYear, y - 1));
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => Math.min(effectiveMaxYear, y + 1));
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handlePickDate = (iso: string) => {
    onChange(iso);
    setIsOpen(false);
  };

  return (
    <div
      ref={containerRef}
      className={`relative ${variant === 'field' ? 'w-full' : 'inline-flex'} ${className}`}
    >
      {variant === 'icon' ? (
        <button
          type="button"
          disabled={disabled}
          title={title || 'Pilih tanggal spesifik'}
          onClick={() => !disabled && setIsOpen((o) => !o)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[12px] font-semibold transition-all cursor-pointer ${
            active || isOpen
              ? 'bg-primary text-white border-primary shadow-sm'
              : 'bg-white text-on-surface-variant border-outline-variant/60 hover:border-primary hover:text-primary'
          }`}
        >
          <span className="material-symbols-outlined text-[17px]">calendar_month</span>
          {active && value && <span>{formatDateShortID(value)}</span>}
        </button>
      ) : (
        <div
          onClick={() => !disabled && setIsOpen((o) => !o)}
          className={`w-full px-3.5 py-2.5 bg-white border rounded-xl text-[13.5px] flex items-center justify-between gap-2 transition-all ${
            isOpen
              ? 'border-primary ring-2 ring-primary/20'
              : 'border-outline-variant/60 hover:border-primary/60'
          } ${
            disabled
              ? 'bg-surface-container-low/50 text-on-surface-variant cursor-not-allowed'
              : 'cursor-pointer'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-[18px] text-primary shrink-0">
              calendar_month
            </span>
            <span className={`truncate ${parsed ? 'text-on-surface font-medium' : 'text-outline/65'}`}>
              {parsed ? formatDateShortID(value) : placeholder}
            </span>
          </div>
          {clearable && parsed && !disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="w-5 h-5 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low hover:text-error shrink-0"
              aria-label="Hapus tanggal"
            >
              <span className="material-symbols-outlined text-[14px]">close</span>
            </button>
          )}
        </div>
      )}

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              left: coords.left,
              width: 280,
              top: coords.openUp ? undefined : coords.top,
              bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
              zIndex: 9999,
            }}
            className="bg-white border border-outline-variant/60 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in duration-150"
          >
            {/* Header */}
            <div className="px-3 py-2.5 bg-[#FBF8F3] border-b border-outline-variant/30 flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={goPrevMonth}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-white hover:text-primary transition-colors"
                aria-label="Bulan sebelumnya"
              >
                <span className="material-symbols-outlined text-[18px]">chevron_left</span>
              </button>

              <button
                type="button"
                onClick={() => setShowYearPicker((s) => !s)}
                className="px-2.5 py-1 rounded-lg hover:bg-white text-[13px] font-bold text-primary flex items-center gap-1 transition-colors"
              >
                <span>
                  {MONTHS_ID[viewMonth]} {viewYear}
                </span>
                <span
                  className={`material-symbols-outlined text-[15px] transition-transform ${
                    showYearPicker ? 'rotate-180' : ''
                  }`}
                >
                  expand_more
                </span>
              </button>

              <button
                type="button"
                onClick={goNextMonth}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-white hover:text-primary transition-colors"
                aria-label="Bulan berikutnya"
              >
                <span className="material-symbols-outlined text-[18px]">chevron_right</span>
              </button>
            </div>

            {showYearPicker ? (
              <div className="p-3 space-y-2.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">
                    Pilih Bulan
                  </p>
                  <div className="grid grid-cols-4 gap-1">
                    {MONTHS_SHORT_ID.map((mLabel, mIdx) => (
                      <button
                        key={mLabel}
                        type="button"
                        onClick={() => setViewMonth(mIdx)}
                        className={`py-1.5 rounded-lg text-[11.5px] font-semibold transition-colors ${
                          viewMonth === mIdx
                            ? 'bg-primary text-white'
                            : 'bg-surface-container-low/60 text-on-surface hover:bg-primary-container/30'
                        }`}
                      >
                        {mLabel}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">
                    Pilih Tahun
                  </p>
                  <div className="grid grid-cols-4 gap-1 max-h-36 overflow-y-auto pr-1 custom-scrollbar">
                    {yearsList.map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => {
                          setViewYear(yr);
                          setShowYearPicker(false);
                        }}
                        className={`py-1.5 rounded-lg text-[11.5px] font-semibold transition-colors ${
                          viewYear === yr
                            ? 'bg-primary text-white'
                            : 'bg-surface-container-low/60 text-on-surface hover:bg-primary-container/30'
                        }`}
                      >
                        {yr}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3">
                <div className="grid grid-cols-7 gap-1 mb-1">
                  {DAY_HEADERS.map((dh) => (
                    <div
                      key={dh}
                      className="text-center text-[10.5px] font-bold text-on-surface-variant py-1"
                    >
                      {dh}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {calendarCells.map((cell, idx) => {
                    if (!cell) return <div key={`e-${idx}`} />;
                    const isSelected = value?.startsWith(cell.iso);
                    const isToday = cell.iso === todayISO;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() => handlePickDate(cell.iso)}
                        className={`h-8 w-8 mx-auto rounded-lg text-[12px] font-semibold transition-all flex items-center justify-center ${
                          isSelected
                            ? 'bg-primary text-white shadow-sm'
                            : isToday
                            ? 'ring-1 ring-primary text-primary bg-primary-container/25 font-bold'
                            : 'text-on-surface hover:bg-primary-container/30'
                        }`}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Footer shortcuts */}
            <div className="px-3 py-2 bg-[#FBF8F3] border-t border-outline-variant/25 flex items-center justify-between">
              <button
                type="button"
                onClick={() => handlePickDate(todayISO)}
                className="text-[11.5px] font-bold text-primary hover:underline"
              >
                Hari Ini
              </button>
              {clearable && value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setIsOpen(false);
                  }}
                  className="text-[11.5px] font-semibold text-on-surface-variant hover:text-error"
                >
                  Hapus
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
