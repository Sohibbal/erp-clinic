'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface AppSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface AppSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: AppSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
  emptyText?: string;
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  openUp: boolean;
}

/**
 * Standardized Sunrise-themed dropdown select rendered via React Portal
 * (`position: fixed` on `document.body`) so it overlays cleanly without
 * ever triggering scrollbars or clipping inside parent cards / modals.
 */
export function AppSelect({
  value,
  onChange,
  options,
  placeholder = 'Pilih opsi...',
  searchPlaceholder = 'Ketik untuk mencari...',
  searchable,
  disabled = false,
  className = '',
  emptyText = 'Opsi tidak ditemukan.',
}: AppSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const enableSearch = searchable ?? options.length > 6;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q))
    );
  }, [options, query]);

  const computeCoords = useCallback((): MenuCoords | null => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const gap = 6;
    const margin = 12;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(240, Math.max(120, (openUp ? spaceAbove : spaceBelow) - (enableSearch ? 52 : 0)));

    return {
      top: openUp ? rect.top - gap : rect.bottom + gap,
      left: rect.left,
      width: rect.width,
      maxHeight,
      openUp,
    };
  }, [enableSearch]);

  const updatePosition = useCallback(() => {
    const next = computeCoords();
    if (next) setCoords(next);
  }, [computeCoords]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleScrollOrResize = (e: Event) => {
      // Allow scrolling inside the menu list itself without closing/jittering
      if (e.target && menuRef.current?.contains(e.target as Node)) return;
      updatePosition();
    };
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setIsOpen(false);
        setQuery('');
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (isOpen) {
      const idx = filteredOptions.findIndex((o) => o.value === value);
      setHighlightedIdx(idx >= 0 ? idx : 0);
      if (enableSearch) {
        setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    }
  }, [isOpen, enableSearch]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [query]);

  const handleSelect = (opt: AppSelectOption) => {
    onChange(opt.value);
    setIsOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setIsOpen(true);
      return;
    }
    if (!isOpen) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => Math.min(prev + 1, Math.max(filteredOptions.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[highlightedIdx];
      if (target) handleSelect(target);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      setQuery('');
    }
  };

  return (
    <div ref={containerRef} className={`relative w-full ${className}`} onKeyDown={handleKeyDown}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (!isOpen) {
            setCoords(computeCoords());
            setIsOpen(true);
          } else {
            setIsOpen(false);
            setQuery('');
          }
        }}
        className={`w-full px-3.5 py-2.5 bg-white border rounded-xl text-[13.5px] flex items-center justify-between gap-2 text-left transition-all outline-none ${
          isOpen
            ? 'border-primary ring-2 ring-primary/20'
            : 'border-outline-variant/60 hover:border-primary/60'
        } ${
          disabled
            ? 'bg-surface-container-low/50 text-on-surface-variant cursor-not-allowed'
            : 'cursor-pointer'
        }`}
      >
        <span
          className={`truncate ${
            selectedOption ? 'text-on-surface font-medium' : 'text-outline/65'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span
          className={`material-symbols-outlined text-[19px] text-on-surface-variant shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-primary' : ''
          }`}
        >
          expand_more
        </span>
      </button>

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              left: coords.left,
              width: coords.width,
              top: coords.openUp ? undefined : coords.top,
              bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
              zIndex: 9999,
            }}
            className="bg-white border border-outline-variant/60 rounded-xl shadow-2xl overflow-hidden animate-in fade-in duration-150"
          >
            {enableSearch && (
              <div className="p-2 border-b border-outline-variant/25 bg-[#FBF8F3]">
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-[16px] pointer-events-none">
                    search
                  </span>
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full pl-8 pr-3 py-1.5 bg-white border border-outline-variant/60 rounded-lg text-[12.5px] text-on-surface placeholder:text-outline/65 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                  />
                </div>
              </div>
            )}

            <div
              style={{ maxHeight: coords.maxHeight }}
              className="overflow-y-auto divide-y divide-outline-variant/15 custom-scrollbar"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-4 py-4 text-center text-[12.5px] text-on-surface-variant">
                  {emptyText}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightedIdx;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => handleSelect(opt)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-primary text-white'
                          : isHighlighted
                          ? 'bg-primary-container/35 text-on-surface'
                          : 'bg-white text-on-surface hover:bg-primary-container/20'
                      }`}
                    >
                      <div className="min-w-0">
                        <p
                          className={`text-[13px] font-semibold truncate ${
                            isSelected ? 'text-white' : 'text-on-surface'
                          }`}
                        >
                          {opt.label}
                        </p>
                        {opt.sublabel && (
                          <p
                            className={`text-[11px] truncate mt-0.5 ${
                              isSelected ? 'text-white/85' : 'text-on-surface-variant'
                            }`}
                          >
                            {opt.sublabel}
                          </p>
                        )}
                      </div>
                      {isSelected && (
                        <span className="material-symbols-outlined text-[17px] text-white shrink-0">
                          check_circle
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
