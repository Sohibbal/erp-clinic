import React from 'react';

interface PageHeaderProps {
  icon: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

/**
 * Standardized 64px (h-16) page header whose bottom border aligns pixel-perfectly
 * with the 64px logo header divider in all three role sidebars.
 */
export function PageHeader({ icon, title, subtitle, actions }: PageHeaderProps) {
  return (
    <header className="h-16 px-6 bg-white/85 backdrop-blur-md border-b border-outline-variant/30 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-30 print:hidden">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-primary-container/60 text-primary flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </div>
        <div className="min-w-0">
          <h1 className="font-headline-sm text-[17px] font-bold text-primary leading-tight truncate">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[11.5px] text-on-surface-variant leading-tight truncate">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}
