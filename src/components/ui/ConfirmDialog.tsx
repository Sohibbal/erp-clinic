'use client';

import React, { useEffect } from 'react';

interface ConfirmDialogProps {
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  icon?: string;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const VARIANT_META = {
  danger: {
    badgeBg: 'bg-red-50 border-red-200',
    iconColor: 'text-red-600',
    confirmBtn: 'bg-red-600 hover:bg-red-700 text-white shadow-sm',
    defaultIcon: 'delete_forever',
  },
  warning: {
    badgeBg: 'bg-amber-50 border-amber-200',
    iconColor: 'text-amber-600',
    confirmBtn: 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm',
    defaultIcon: 'warning',
  },
  primary: {
    badgeBg: 'bg-primary-container/50 border-primary/30',
    iconColor: 'text-primary',
    confirmBtn: 'bg-primary hover:opacity-95 text-white shadow-sm',
    defaultIcon: 'help',
  },
};

/**
 * Standardized Sunrise-themed confirmation dialog replacing native browser
 * `window.confirm()` / `alert()` popups across all roles.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel = 'Ya, Hapus',
  cancelLabel = 'Batal',
  variant = 'danger',
  icon,
  isLoading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const meta = VARIANT_META[variant];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, isLoading]);

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={() => !isLoading && onCancel()}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-outline-variant/40 overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 text-center space-y-4">
          <div
            className={`w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center ${meta.badgeBg}`}
          >
            <span className={`material-symbols-outlined text-[28px] ${meta.iconColor}`}>
              {icon || meta.defaultIcon}
            </span>
          </div>

          <div className="space-y-1.5">
            <h3 className="font-headline-sm text-[18px] font-bold text-on-surface">{title}</h3>
            <div className="text-[13px] text-on-surface-variant leading-relaxed">{description}</div>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#FBF8F3] border-t border-outline-variant/30 flex items-center gap-3">
          <button
            type="button"
            disabled={isLoading}
            onClick={onCancel}
            className="flex-1 px-4 py-2.5 rounded-xl border border-outline-variant/70 bg-white text-on-surface-variant font-label-md text-[13.5px] font-semibold hover:bg-surface-container-low transition-colors disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={onConfirm}
            className={`flex-1 px-4 py-2.5 rounded-xl font-label-md text-[13.5px] font-semibold transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] disabled:opacity-60 ${meta.confirmBtn}`}
          >
            {isLoading && (
              <span className="material-symbols-outlined text-[16px] animate-spin">
                progress_activity
              </span>
            )}
            {isLoading ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
