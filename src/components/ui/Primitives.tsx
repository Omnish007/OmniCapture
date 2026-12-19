import React from 'react';

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg' | 'icon';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap shrink-0 rounded-[var(--radius-md)] transition-[background-color,border-color,transform,opacity,box-shadow,filter] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.975] disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]';
  const variants: Record<string, string> = {
    primary:
      'bg-gradient-to-b from-[#3372f5] to-[var(--color-primary)] text-white shadow-[var(--shadow-primary-btn)] hover:brightness-105',
    secondary:
      'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-xs)] hover:bg-[var(--color-bg-subtle)] hover:ring-[var(--color-border-strong)]',
    ghost:
      'bg-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]',
    danger:
      'bg-gradient-to-b from-[#ef4444] to-[var(--color-error)] text-white shadow-[0_1px_2px_rgba(220,38,38,0.3),inset_0_1px_0_rgba(255,255,255,0.2)] hover:brightness-105',
  };
  const sizes: Record<string, string> = {
    sm: 'h-8.5 px-3 text-[12.5px]',
    md: 'h-9.5 px-4 text-[13.5px]',
    lg: 'h-11 px-5 text-[14.5px]',
    icon: 'h-9 w-9 p-0',
  };
  return (
    <button className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  id,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  label: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onCheckedChange(!checked)}
      className={`relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-full transition-[background-color,box-shadow] duration-150 ${
        checked
          ? 'bg-[var(--color-primary)] shadow-[inset_0_1px_2px_rgba(0,0,0,0.18)]'
          : 'bg-[var(--color-bg-muted)] ring-1 ring-inset ring-[var(--color-border-default)]'
      }`}
    >
      <span
        className={`pointer-events-none block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.22)] transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          checked ? 'translate-x-[20px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start sm:items-end justify-between gap-4 pb-1">
      <div className="max-w-2xl">
        <h1 className="font-[var(--font-display)] text-[length:var(--text-h1)] font-semibold tracking-[-0.03em] text-[var(--color-text-primary)]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 text-[14.5px] leading-relaxed text-[var(--color-text-secondary)]">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--radius-xl)] bg-[var(--color-bg-surface)] px-8 py-16 text-center ring-1 ring-dashed ring-[var(--color-border-default)]">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)]">
        {icon}
      </div>
      <h2 className="font-[var(--font-display)] text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--color-text-primary)]">
        {title}
      </h2>
      <p className="mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-[var(--color-text-secondary)]">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center rounded-[6px] bg-[var(--color-bg-surface)] px-1.5 py-[2px] font-mono text-[10.5px] font-medium tracking-tight text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-default)] shadow-[0_1px_0_var(--color-border-subtle)]">
      {children}
    </kbd>
  );
}
