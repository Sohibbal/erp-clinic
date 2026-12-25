import React from 'react';

interface EmptyStateCardProps {
  icon: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
}

export function EmptyStateCard({
  icon,
  title,
  description,
  action,
  compact = false,
}: EmptyStateCardProps) {
  return (
    <div
      className={`flex-1 flex flex-col items-center justify-center text-center ${
        compact ? 'py-8 px-4' : 'py-12 px-6'
      }`}
    >
      <div className="w-16 h-16 rounded-2xl bg-[#F7F0E7] border border-primary/15 flex items-center justify-center text-primary/70 mb-4 shadow-sm">
        <span className="material-symbols-outlined text-[32px]">{icon}</span>
      </div>
      <h4 className="font-headline-sm text-[15px] font-bold text-on-surface">{title}</h4>
      {description && (
        <p className="text-[12.5px] text-on-surface-variant max-w-xs mt-1 leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
