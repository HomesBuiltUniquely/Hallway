'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Info, Search, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { employeeBugDetailHref, canAccessBugAdmin, canAccessBugEmployee } from '../../lib/bugAccess';
import type {
  BugListFilters,
  EmployeeBugDatePreset,
  EmployeeBugKpiKey,
  EmployeeBugListFilters,
  EmployeeBugStatusFilter,
} from '../../lib/bugReportFilters';
import {
  EMPLOYEE_BUG_DATE_PRESET_OPTIONS,
  employeeDateRangeFromPreset,
} from '../../lib/bugReportFilters';
import { bugDetailHref, formatBugDateTime } from '../../lib/bugReportFilters';
import {
  BUG_ISSUE_TYPE_LABELS,
  BUG_ISSUE_TYPES,
  BUG_MODULES,
  BUG_SEVERITIES,
  BUG_STATUSES,
  type BugDetailOrigin,
  type BugIssueType,
  type BugModule,
  type BugReport,
  type BugSeverity,
  type BugStatus,
} from '../../types/bugs';
import { bugEvidenceMediaKind } from '../../lib/bugEvidenceLimits';
import EmptyState from '../common/EmptyState';

const STATUS_CLASS: Record<BugStatus, string> = {
  Reported: 'bg-brand/10 text-brand border-brand/25',
  'Under Review': 'bg-accent-gold/30 text-ink border-accent-gold',
  'In Progress': 'bg-accent-cyan/15 text-ink border-accent-cyan/40',
  Solved: 'bg-accent-cyan/10 text-ink border-accent-cyan/30',
  Resolved: 'bg-ink/10 text-ink border-ink/20',
  Reopened: 'bg-brand/10 text-brand border-brand/40',
  Duplicate: 'bg-surface-muted text-ink/70 border-beige',
};

const SEVERITY_CLASS: Record<BugSeverity, string> = {
  Critical: 'bg-brand text-white border-brand',
  High: 'bg-brand/10 text-brand border-brand/30',
  Medium: 'bg-accent-gold/35 text-ink border-accent-gold',
  Low: 'bg-surface-muted text-ink border-beige',
};

export function BugStatusBadge({ status }: { status: BugStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${STATUS_CLASS[status]}`}
    >
      {status}
    </span>
  );
}

export function BugSeverityBadge({ severity }: { severity: BugSeverity }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${SEVERITY_CLASS[severity]}`}
    >
      {severity}
    </span>
  );
}

export function BugAdminGate({ children }: { children: React.ReactNode }) {
  const { currentUser } = useApp();
  if (!canAccessBugAdmin(currentUser)) {
    return (
      <EmptyState
        title="Access restricted"
        description="Bug Resolution administration is available to Super Admin only."
      />
    );
  }
  return <>{children}</>;
}

export function BugEmployeeGate({ children }: { children: React.ReactNode }) {
  const { currentUser } = useApp();
  if (!canAccessBugEmployee(currentUser)) {
    return (
      <EmptyState
        title="Access restricted"
        description="My Bug Reports is available to employees. Super Admins use Bug Resolution in Support & QA."
      />
    );
  }
  return <>{children}</>;
}

export function BugPageHeader({
  title,
  subtitle,
  badge,
  action,
}: {
  title: string;
  subtitle: string;
  badge?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">{title}</h1>
          {badge && (
            <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-800">
              {badge}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-ink/60 sm:text-sm">{subtitle}</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export interface BugDashboardKpiCounts {
  total: number;
  reported: number;
  underReview: number;
  inProgress: number;
  solved: number;
  resolved: number;
  reopened: number;
  duplicate: number;
}

const KPI_CARDS: {
  key: keyof BugDashboardKpiCounts;
  label: string;
  borderClass: string;
  accentClass: string;
}[] = [
  { key: 'total', label: 'Total', borderClass: 'border-slate-300', accentClass: 'text-ink' },
  { key: 'reported', label: 'Reported', borderClass: 'border-brand/40', accentClass: 'text-brand' },
  { key: 'underReview', label: 'Under Review', borderClass: 'border-accent-gold', accentClass: 'text-ink' },
  { key: 'inProgress', label: 'In Progress', borderClass: 'border-accent-cyan', accentClass: 'text-accent-cyan' },
  { key: 'solved', label: 'Solved', borderClass: 'border-accent-cyan/50', accentClass: 'text-ink' },
  { key: 'resolved', label: 'Resolved', borderClass: 'border-ink/30', accentClass: 'text-ink' },
  { key: 'reopened', label: 'Reopened', borderClass: 'border-brand/50', accentClass: 'text-brand' },
  { key: 'duplicate', label: 'Duplicate', borderClass: 'border-beige', accentClass: 'text-ink/70' },
];

export function countBugDashboardKpis(reports: BugReport[]): BugDashboardKpiCounts {
  const byStatus = (status: BugStatus) =>
    reports.filter((b) => b.status === status).length;
  return {
    total: reports.length,
    reported: byStatus('Reported'),
    underReview: byStatus('Under Review'),
    inProgress: byStatus('In Progress'),
    solved: byStatus('Solved'),
    resolved: byStatus('Resolved'),
    reopened: byStatus('Reopened'),
    duplicate: byStatus('Duplicate'),
  };
}

export function BugKpiRow({
  counts,
  onKpiClick,
  activeKpiKey,
}: {
  counts: BugDashboardKpiCounts;
  onKpiClick?: (key: EmployeeBugKpiKey) => void;
  activeKpiKey?: EmployeeBugKpiKey | null;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
      {KPI_CARDS.map((card) => {
        const clickable = Boolean(onKpiClick);
        const active = activeKpiKey === card.key;
        const inner = (
          <>
            <p className="text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              {card.label}
            </p>
            <p className={`mt-1 text-2xl font-black tracking-tight ${card.accentClass}`}>
              {counts[card.key]}
            </p>
            <p className="mt-1 text-[10px] font-semibold text-ink/45">
              {clickable ? 'Click to filter' : 'Total reports'}
            </p>
          </>
        );
        if (!clickable) {
          return (
            <div
              key={card.key}
              className={`rounded-2xl border-2 bg-white p-4 dark:bg-panel ${card.borderClass}`}
            >
              {inner}
            </div>
          );
        }
        return (
          <button
            key={card.key}
            type="button"
            onClick={() => onKpiClick?.(card.key as EmployeeBugKpiKey)}
            className={`rounded-2xl border-2 bg-white p-4 text-left transition dark:bg-panel ${card.borderClass} ${
              active ? 'ring-2 ring-brand ring-offset-2' : 'hover:bg-surface-muted/80'
            }`}
          >
            {inner}
          </button>
        );
      })}
    </div>
  );
}

export const bugHallwaySelectTriggerClass =
  'w-full rounded-xl border border-beige bg-surface-muted px-3 py-2 text-xs font-semibold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 dark:bg-surface-muted';

const selectClass = bugHallwaySelectTriggerClass;

export function bugSeverityFilterOptions(): { value: BugSeverity | 'All'; label: string }[] {
  return [
    { value: 'All', label: 'All severities' },
    ...BUG_SEVERITIES.map((s) => ({ value: s, label: s })),
  ];
}

export function bugModuleFilterOptions(): { value: BugModule | 'All'; label: string }[] {
  return [
    { value: 'All', label: 'All modules' },
    ...BUG_MODULES.map((m) => ({ value: m, label: m })),
  ];
}

export function bugStatusFilterOptions(
  showOpen = false
): { value: EmployeeBugStatusFilter; label: string }[] {
  const opts: { value: EmployeeBugStatusFilter; label: string }[] = [
    { value: 'All', label: 'All statuses' },
  ];
  if (showOpen) {
    opts.push({ value: 'Open', label: 'Open (Reported / Review)' });
  }
  return [...opts, ...BUG_STATUSES.map((s) => ({ value: s, label: s }))];
}

export function bugModulePickerOptions(
  modules: BugModule[]
): { value: BugModule; label: string }[] {
  return modules.map((m) => ({ value: m, label: m }));
}

export function bugSeverityPickerOptions(): { value: BugSeverity; label: string }[] {
  return BUG_SEVERITIES.map((s) => ({ value: s, label: s }));
}

export function bugIssueTypePickerOptions(): { value: BugIssueType; label: string }[] {
  return BUG_ISSUE_TYPES.map((t) => ({ value: t, label: BUG_ISSUE_TYPE_LABELS[t] }));
}

export function BugHallwaySelect<T extends string>({
  value,
  onChange,
  options,
  disabled,
  triggerClassName = '',
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          if (!disabled) setOpen((o) => !o);
        }}
        className={`${bugHallwaySelectTriggerClass} flex items-center justify-between gap-2 text-left ${triggerClassName} ${
          disabled ? 'cursor-not-allowed opacity-60' : ''
        } ${open ? 'border-brand ring-2 ring-brand/20' : ''}`}
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-ink/45 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && !disabled && (
        <ul
          role="listbox"
          className="absolute z-50 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-beige bg-white py-1 shadow-[0_8px_24px_rgba(50,38,28,0.12)] dark:bg-panel"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <li key={opt.value} role="option" aria-selected={active}>
                <button
                  type="button"
                  className={`w-full px-3 py-2 text-left text-xs font-semibold transition-colors hover:bg-surface-muted ${
                    active ? 'bg-brand/10 font-bold text-brand' : 'text-ink'
                  }`}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  {opt.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function EmployeeBugFilterBar({
  filters,
  onChange,
  searchPlaceholder,
}: {
  filters: EmployeeBugListFilters;
  onChange: (patch: Partial<EmployeeBugListFilters>) => void;
  searchPlaceholder: string;
}) {
  const applyPreset = (preset: EmployeeBugDatePreset) => {
    if (preset === 'custom') {
      onChange({ datePreset: 'custom' });
      return;
    }
    const range = employeeDateRangeFromPreset(preset);
    onChange({ datePreset: preset, ...range });
  };

  return (
    <div className="rounded-2xl border border-beige bg-white p-4 dark:bg-panel">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1">
          <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Severity
          </span>
          <BugHallwaySelect
            value={filters.severity}
            onChange={(severity) => onChange({ severity })}
            options={bugSeverityFilterOptions()}
          />
        </label>

        <label className="space-y-1">
          <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Date range
          </span>
          <BugHallwaySelect
            value={filters.datePreset}
            onChange={(preset) => applyPreset(preset)}
            options={EMPLOYEE_BUG_DATE_PRESET_OPTIONS}
          />
        </label>

        <label className="space-y-1 sm:col-span-2 lg:col-span-1">
          <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Search
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink/40" />
            <input
              type="search"
              value={filters.search}
              onChange={(e) => onChange({ search: e.target.value })}
              placeholder={searchPlaceholder}
              className={`${selectClass} pl-9`}
            />
          </div>
        </label>
      </div>

      {filters.datePreset === 'custom' && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              From
            </span>
            <input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => onChange({ dateFrom: e.target.value })}
              className={selectClass}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              To
            </span>
            <input
              type="date"
              value={filters.dateTo}
              onChange={(e) => onChange({ dateTo: e.target.value })}
              className={selectClass}
            />
          </label>
        </div>
      )}
    </div>
  );
}

export function BugFilterBar({
  filters,
  onChange,
  searchPlaceholder,
  showDateRange = false,
  showOpenStatus = false,
  showStatusFilter = true,
  layout = 'dashboard',
}: {
  filters: BugListFilters;
  onChange: (patch: Partial<BugListFilters>) => void;
  searchPlaceholder: string;
  showDateRange?: boolean;
  showOpenStatus?: boolean;
  /** When false, status is controlled elsewhere (e.g. KPI cards). */
  showStatusFilter?: boolean;
  layout?: 'dashboard' | 'compact';
}) {
  const gridClass =
    layout === 'dashboard'
      ? showStatusFilter
        ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6'
        : 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
      : 'grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4';

  const applyAdminDatePreset = (preset: EmployeeBugDatePreset) => {
    if (preset === 'custom') {
      onChange({ datePreset: 'custom' });
      return;
    }
    const range = employeeDateRangeFromPreset(preset);
    onChange({ datePreset: preset, ...range });
  };

  return (
    <div className="rounded-2xl border border-beige bg-white p-4 dark:bg-panel">
      <div className={gridClass}>
        {showStatusFilter && (
          <label className="space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              Status
            </span>
            <BugHallwaySelect
              value={filters.status}
              onChange={(status) => onChange({ status })}
              options={bugStatusFilterOptions(showOpenStatus)}
            />
          </label>
        )}

        <label className="space-y-1">
          <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Module
          </span>
          <BugHallwaySelect
            value={filters.module}
            onChange={(module) => onChange({ module })}
            options={bugModuleFilterOptions()}
          />
        </label>

        <label className="space-y-1">
          <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Severity
          </span>
          <BugHallwaySelect
            value={filters.severity}
            onChange={(severity) => onChange({ severity })}
            options={bugSeverityFilterOptions()}
          />
        </label>

        {showDateRange && (
          <label className="space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              Date range
            </span>
            <BugHallwaySelect
              value={filters.datePreset}
              onChange={applyAdminDatePreset}
              options={EMPLOYEE_BUG_DATE_PRESET_OPTIONS}
            />
          </label>
        )}

        <label className="space-y-1 xl:col-span-2">
          <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Search
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink/40" />
            <input
              type="search"
              value={filters.search}
              onChange={(e) => onChange({ search: e.target.value })}
              placeholder={searchPlaceholder}
              className={`${selectClass} pl-9`}
            />
          </div>
        </label>

      </div>
      {showDateRange && filters.datePreset === 'custom' && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              From
            </span>
            <input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => onChange({ dateFrom: e.target.value })}
              className={selectClass}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              To
            </span>
            <input
              type="date"
              value={filters.dateTo}
              onChange={(e) => onChange({ dateTo: e.target.value })}
              className={selectClass}
            />
          </label>
        </div>
      )}
    </div>
  );
}

const DESC_SECTION_LABEL =
  'text-[10px] font-extrabold uppercase tracking-widest text-ink/50';

export function bugEvidenceImageSrc(ev: { id: string; url?: string }): string | undefined {
  const direct = ev.url?.trim();
  if (direct) return direct;
  if (ev.id) {
    return `/api/support/bugs/evidence/${encodeURIComponent(ev.id)}/file`;
  }
  return undefined;
}

function BugFullDescriptionBody({ bug }: { bug: BugReport }) {
  const wrong =
    bug.whatWentWrong?.trim() || bug.description?.trim() || '';
  const expected = bug.expectedBehaviour?.trim() || '';
  const steps = bug.stepsToReproduce.filter((s) => s.trim());
  const shots =
    bug.evidence?.map((e) => ({ ev: e, src: bugEvidenceImageSrc(e) })).filter((x) => x.src) ?? [];

  return (
  <div className="mt-3 max-h-[min(70vh,520px)] space-y-4 overflow-y-auto pr-1">
      {shots.length > 0 && (
        <section>
          <p className={DESC_SECTION_LABEL}>Screenshots / video ({shots.length})</p>
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {shots.map(({ ev, src }) => {
              const isVideo = bugEvidenceMediaKind(ev) === 'video';
              return (
                <div
                  key={ev.id}
                  className="overflow-hidden rounded-xl border border-beige bg-surface-muted"
                >
                  {isVideo ? (
                    <video src={src} controls preload="metadata" className="max-h-48 w-full bg-ink/90" />
                  ) : (
                    <a href={src} target="_blank" rel="noopener noreferrer" className="block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={src}
                        alt={ev.caption || ev.fileName || 'Screenshot'}
                        className="max-h-48 w-full object-contain"
                      />
                    </a>
                  )}
                  {(ev.fileName || ev.caption) && (
                    <p className="truncate px-2 py-1.5 text-[10px] font-semibold text-ink/60">
                      {ev.caption || ev.fileName}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {wrong && (
        <section className="rounded-xl border border-brand/25 bg-brand/[0.06] px-3 py-3">
          <p className={`${DESC_SECTION_LABEL} text-brand`}>What went wrong</p>
          <p className="mt-2 text-sm font-bold leading-6 text-ink">{wrong}</p>
        </section>
      )}

      {expected && (
        <section className="rounded-xl border border-beige bg-surface-muted/60 px-3 py-3">
          <p className={DESC_SECTION_LABEL}>Expected behaviour</p>
          <p className="mt-2 text-sm font-semibold leading-6 text-ink/90">{expected}</p>
        </section>
      )}

      {steps.length > 0 && (
        <section className="rounded-xl border border-beige bg-surface-muted/60 px-3 py-3">
          <p className={DESC_SECTION_LABEL}>Steps to reproduce</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm font-semibold leading-6 text-ink/90">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      )}

      {!wrong && !expected && steps.length === 0 && shots.length === 0 && (
        <p className="text-xs text-ink/55">No additional description.</p>
      )}
    </div>
  );
}

function BugHeadingCell({ bug }: { bug: BugReport }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative flex items-start gap-1.5">
      <span className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold text-ink">
        {bug.title}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="mt-0.5 shrink-0 rounded-md p-0.5 text-ink/45 hover:bg-surface-muted hover:text-brand"
        aria-label="View description and screenshots"
        aria-expanded={open}
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
          <button
            type="button"
            className="absolute inset-0 cursor-default"
            aria-label="Close description"
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-labelledby={`bug-desc-${bug.id}`}
            className="relative z-10 w-full max-w-lg rounded-2xl border border-beige bg-white p-4 shadow-xl dark:bg-panel sm:max-w-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p
                  id={`bug-desc-${bug.id}`}
                  className="text-[10px] font-extrabold uppercase tracking-widest text-ink/50"
                >
                  Full description
                </p>
                <p className="mt-1 text-sm font-bold text-ink">{bug.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-ink/50 hover:bg-surface-muted"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <BugFullDescriptionBody bug={bug} />
          </div>
        </div>
      )}
    </div>
  );
}

export function BugReportsTable({
  reports,
  from,
  variant = 'admin',
}: {
  reports: BugReport[];
  from?: BugDetailOrigin;
  variant?: 'admin' | 'employee';
}) {
  if (reports.length === 0) {
    return (
      <EmptyState
        title={
          variant === 'employee'
            ? 'No bug reports match these filters'
            : 'No bug reports match these filters'
        }
        description="Adjust filters or search to see other reports."
      />
    );
  }

  const adminHeadings = [
    'Bug ID',
    'Heading',
    'Module',
    'Reporter',
    'Reported',
    'Severity',
    'Status',
    'Action',
  ];
  const employeeHeadings = [
    'Bug ID',
    'Heading',
    'Module',
    'Issue type',
    'Reported',
    'Severity',
    'Status',
    'Last Updated',
    'Action',
  ];
  const headings = variant === 'employee' ? employeeHeadings : adminHeadings;

  return (
    <div className="overflow-hidden rounded-2xl border border-beige bg-white dark:bg-panel">
      <div className="overflow-x-auto">
        <table className="min-w-[960px] w-full text-left">
          <thead className="bg-surface-muted">
            <tr className="border-b border-beige">
              {headings.map((heading) => (
                <th
                  key={heading}
                  className="px-4 py-3 text-[10px] font-extrabold uppercase tracking-widest text-ink/55"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {reports.map((bug) => (
              <tr
                key={bug.id}
                className="border-b border-beige/70 last:border-b-0 hover:bg-surface-muted/70"
              >
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-brand">
                  {bug.id}
                </td>
                <td className="max-w-[260px] px-4 py-3">
                  <BugHeadingCell bug={bug} />
                </td>
                <td className="px-4 py-3 text-xs font-semibold text-ink/80">{bug.module}</td>
                {variant === 'employee' && (
                  <td className="px-4 py-3 text-xs text-ink/80">
                    {BUG_ISSUE_TYPE_LABELS[bug.issueType]}
                  </td>
                )}
                {variant === 'admin' && (
                  <td className="px-4 py-3 text-xs text-ink/80">{bug.reporter}</td>
                )}
                <td className="whitespace-nowrap px-4 py-3 text-xs text-ink/80">
                  {formatBugDateTime(bug.reportedAt, bug.reportedTime)}
                </td>
                <td className="px-4 py-3">
                  <BugSeverityBadge severity={bug.severity} />
                </td>
                <td className="px-4 py-3">
                  <BugStatusBadge status={bug.status} />
                </td>
                {variant === 'employee' && (
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-ink/70">
                    {formatBugDateTime(
                      bug.lastUpdatedAt.slice(0, 10),
                      bug.lastUpdatedAt.slice(11)
                    )}
                  </td>
                )}
                <td className="px-4 py-3">
                  <RowActions bug={bug} from={from} variant={variant} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RowActions({
  bug,
  from,
  variant,
}: {
  bug: BugReport;
  from?: BugDetailOrigin;
  variant: 'admin' | 'employee';
}) {
  const href =
    variant === 'employee'
      ? employeeBugDetailHref(bug.id)
      : bugDetailHref(bug.id, from || 'center');

  return (
    <Link
      href={href}
      className="inline-flex rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-white hover:bg-brand-hover"
    >
      View
    </Link>
  );
}