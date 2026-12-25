'use client';

import React from 'react';
import { MODAL_INPUT_CLS } from '@/components/ui/form-styles';

interface CurrencyInputProps {
  value: string | number;
  onChange: (rawDigits: string) => void;
  placeholder?: string;
  className?: string;
  prefix?: string;
  required?: boolean;
  disabled?: boolean;
}

export function formatDots(raw: string | number): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('id-ID');
}

export function parseCurrencyDigits(formattedOrRaw: string | number): number {
  const digits = String(formattedOrRaw ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

/**
 * Money input with automatic Indonesian thousand-separator dots (e.g. 150.000).
 * Stores & emits plain numeric digit strings ("150000") so forms stay simple.
 */
export function CurrencyInput({
  value,
  onChange,
  placeholder = '0',
  className = '',
  prefix = 'Rp',
  required = false,
  disabled = false,
}: CurrencyInputProps) {
  const display = formatDots(value);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/\D/g, '');
    // Strip leading zeros unless value is literally "0"
    const normalized = digitsOnly.replace(/^0+(?=\d)/, '');
    onChange(normalized);
  };

  return (
    <div className="relative flex items-center">
      {prefix && (
        <span className="absolute left-3.5 text-[13px] font-bold text-on-surface-variant pointer-events-none select-none">
          {prefix}
        </span>
      )}
      <input
        type="text"
        inputMode="numeric"
        value={display}
        onChange={handleChange}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        className={`${MODAL_INPUT_CLS} ${prefix ? 'pl-10' : ''} tabular-nums ${className}`}
      />
    </div>
  );
}
