'use client';

import React from 'react';

interface DraftBannerProps {
  onClear: () => void;
  label?: string;
}

export function DraftBanner({
  onClear,
  label = 'Draft input sebelumnya dipulihkan.',
}: DraftBannerProps) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-900 text-[12px]">
      <div className="flex items-center gap-2 min-w-0">
        <span className="material-symbols-outlined text-[16px] text-amber-600 shrink-0">
          history
        </span>
        <span className="truncate font-medium">{label}</span>
      </div>
      <button
        type="button"
        onClick={onClear}
        className="text-[11px] font-bold text-amber-800 hover:text-error underline underline-offset-2 shrink-0 cursor-pointer"
      >
        Kosongkan
      </button>
    </div>
  );
}
