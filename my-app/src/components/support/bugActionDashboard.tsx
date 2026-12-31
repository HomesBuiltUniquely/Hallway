'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  RotateCcw,
  Timer,
  Wrench,
} from 'lucide-react';
import type { BugReport } from '../../types/bugs';
import {
  BUG_OVERDUE_PENDING_DAYS,
  type BugActionDashboardFilter,
  buildPriorityActionQueue,
  buildRecentActivityFeed,
  buildVerificationQueue,
  bugMatchesDashboardFilter,
  computeBugActionDashboardCounts,
  daysPending,
  solvedDisplayDate,
} from '../../lib/bugActionDashboard';
import { bugDetailHref, formatBugDateTime } from '../../lib/bugReportFilters';
import {
  BugPageHeader,
  BugSeverityBadge,
  BugStatusBadge,
} from './bugSharedUi';
import EmptyState from '../common/EmptyState';

const DASHBOARD_CARDS: {
  key: NonNullable<BugActionDashboardFilter>;
  label: string;
  subtitle: string;
  countKey: keyof ReturnType<typeof computeBugActionDashboardCounts>;
  borderClass: string;
  iconClass: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    key: 'critical_high',
    label: 'Critical / High priority',
    subtitle: 'Open bugs rated Critical or High',
    countKey: 'criticalHigh',
    borderClass: 'border-brand/50',
    iconClass: 'bg-brand/10 text-brand',
    Icon: AlertTriangle,
  },
  {
    key: 'pending_action',
    label: 'Pending action',
    subtitle: 'Reported or under review',
    countKey: 'pendingAction',
    borderClass: 'border-accent-gold',
    iconClass: 'bg-accent-gold/25 text-ink',
    Icon: ClipboardList,
  },
  {
    key: 'overdue',
    label: 'Overdue bugs',
    subtitle: `Open longer than ${BUG_OVERDUE_PENDING_DAYS} days`,
    countKey: 'overdue',
    borderClass: 'border-brand/35',
    iconClass: 'bg-brand/[0.08] text-brand',
    Icon: Timer,
  },
  {
    key: 'reopened',
    label: 'Reopened bugs',
    subtitle: 'Returned after solve',
    countKey: 'reopened',
    borderClass: 'border-brand/40',
    iconClass: 'bg-brand/10 text-brand',
    Icon: RotateCcw,
  },
  {
    key: 'awaiting_verification',
    label: 'Awaiting verification',
    subtitle: 'Marked solved — confirm fix',
    countKey: 'awaitingVerification',
    borderClass: 'border-accent-cyan/60',
    iconClass: 'bg-accent-cyan/15 text-accent-cyan',
    Icon: CheckCircle2,
  },
  {
    key: 'in_progress',
    label: 'In progress',
    subtitle: 'Actively being worked on',
    countKey: 'inProgress',
    borderClass: 'border-accent-cyan',
    iconClass: 'bg-accent-cyan/20 text-ink',
    Icon: Wrench,
  },
];

function SectionShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-beige bg-white dark:bg-panel">
      <div className="border-b border-beige px-4 py-3 sm:px-5">
        <h2 className="text-sm font-black text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-[11px] text-ink/55">{description}</p>}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function ViewBugLink({ id }: { id: string }) {
  return (
    <Link
      href={bugDetailHref(id, 'center')}
      className="inline-flex rounded-lg border border-beige bg-surface-muted px-3 py-1.5 text-[11px] font-bold text-ink hover:border-brand/40 hover:text-brand"
    >
      View
    </Link>
  );
}

function DashboardTable({
  columns,
  children,
  minWidth = 720,
}: {
  columns: string[];
  children: React.ReactNode;
  minWidth?: number;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-beige">
      <table className="w-full text-left" style={{ minWidth }}>
        <thead className="bg-surface-muted">
          <tr className="border-b border-beige">
            {columns.map((col) => (
              <th
                key={col}
                className="px-3 py-2.5 text-[10px] font-extrabold uppercase tracking-widest text-ink/55"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function BugActionDashboard({
  reports,
  loading,
  error,
  onRefresh,
}: {
  reports: BugReport[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<BugActionDashboardFilter>(null);

  useEffect(() => {
    const onFocus = () => onRefresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [onRefresh]);

  const counts = useMemo(() => computeBugActionDashboardCounts(reports), [reports]);

  const priorityQueue = useMemo(() => {
    const base = buildPriorityActionQueue(reports);
    if (!filter || filter === 'awaiting_verification') return base;
    return base.filter((b) => bugMatchesDashboardFilter(b, filter));
  }, [reports, filter]);

  const verificationQueue = useMemo(() => {
    if (filter && filter !== 'awaiting_verification') return [];
    return buildVerificationQueue(reports);
  }, [reports, filter]);

  const recentActivity = useMemo(() => buildRecentActivityFeed(reports), [reports]);

  const showPrioritySection = !filter || filter !== 'awaiting_verification';
  const showVerificationSection = !filter || filter === 'awaiting_verification';

  const priorityEmpty =
  filter === 'awaiting_verification' ? false : priorityQueue.length === 0;

  return (
    <div className="space-y-6">
      <BugPageHeader
        title="Bug Action Dashboard"
        subtitle="Operational triage — priority queues, verification and live activity. Use All Bug Reports for the full register."
        badge="Super Admin · Live ops"
        action={
          <Link
            href="/support/bugs/all"
            className="inline-flex items-center gap-1.5 rounded-xl border border-beige bg-white px-4 py-2 text-xs font-bold text-ink hover:bg-surface-muted dark:bg-panel"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden />
            All Bug Reports
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {DASHBOARD_CARDS.map((card) => {
          const active = filter === card.key;
          const count = counts[card.countKey];
          const { Icon } = card;
          return (
            <button
              key={card.key}
              type="button"
              title="Click to filter"
              onClick={() => setFilter((prev) => (prev === card.key ? null : card.key))}
              className={`rounded-xl border bg-white p-2.5 text-left transition dark:bg-panel ${card.borderClass} ${
                active
                  ? 'ring-1 ring-brand ring-offset-1'
                  : 'hover:bg-surface-muted/50'
              }`}
            >
              <div className="flex items-center gap-2">
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${card.iconClass}`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                </div>
                <p className="ml-auto text-xl font-black leading-none tracking-tight text-ink">
                  {count}
                </p>
              </div>
              <p className="mt-1.5 text-[9px] font-extrabold uppercase leading-tight tracking-wide text-ink">
                {card.label}
              </p>
              <p className="mt-0.5 line-clamp-2 text-[9px] font-medium leading-snug text-ink/50">
                {card.subtitle}
              </p>
            </button>
          );
        })}
      </div>

      {filter && (
        <p className="text-xs font-semibold text-ink/60">
          Showing dashboard filtered by{' '}
          <span className="font-bold text-brand">
            {DASHBOARD_CARDS.find((c) => c.key === filter)?.label}
          </span>
          .{' '}
          <button
            type="button"
            onClick={() => setFilter(null)}
            className="font-bold text-brand underline"
          >
            Clear filter
          </button>
        </p>
      )}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-ink/60">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading bug data…
        </p>
      ) : error ? (
        <p className="text-sm font-semibold text-brand">{error}</p>
      ) : (
        <>
          {showPrioritySection && (
            <SectionShell
              title="Priority Action Queue"
              description="Immediate attention — sorted by severity, reopen status and age."
            >
              {priorityEmpty ? (
                <EmptyState
                  title="No bugs need priority action"
                  description={
                    filter
                      ? 'Nothing matches this filter in the action queue. Try clearing the filter or check Awaiting Verification.'
                      : 'All caught up — no open bugs require triage right now.'
                  }
                />
              ) : (
                <DashboardTable
                  columns={[
                    'Bug ID',
                    'Bug heading',
                    'Module',
                    'Severity',
                    'Status',
                    'Reported',
                    'Days pending',
                    'Action',
                  ]}
                  minWidth={900}
                >
                  {priorityQueue.map((bug) => (
                    <tr
                      key={bug.id}
                      className="border-b border-beige/70 last:border-b-0 hover:bg-surface-muted/60"
                    >
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs font-bold text-brand">
                        {bug.id}
                      </td>
                      <td className="max-w-[200px] px-3 py-3 text-xs font-semibold text-ink">
                        <span className="line-clamp-2">{bug.title}</span>
                      </td>
                      <td className="px-3 py-3 text-xs text-ink/80">{bug.module}</td>
                      <td className="px-3 py-3">
                        <BugSeverityBadge severity={bug.severity} />
                      </td>
                      <td className="px-3 py-3">
                        <BugStatusBadge status={bug.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-ink/75">
                        {formatBugDateTime(bug.reportedAt, bug.reportedTime)}
                      </td>
                      <td className="px-3 py-3 text-xs font-bold text-ink">{daysPending(bug)}</td>
                      <td className="px-3 py-3">
                        <ViewBugLink id={bug.id} />
                      </td>
                    </tr>
                  ))}
                </DashboardTable>
              )}
            </SectionShell>
          )}

          {showVerificationSection && (
          <SectionShell
            title="Awaiting Verification"
            description="Solved tickets — review resolution and mark resolved when confirmed."
          >
            {verificationQueue.length === 0 ? (
              <EmptyState
                title="No bugs awaiting verification"
                description="When issues are marked solved they will appear here for final review."
              />
            ) : (
              <DashboardTable
                columns={['Bug ID', 'Bug heading', 'Module', 'Severity', 'Solved date', 'Action']}
                minWidth={760}
              >
                {verificationQueue.map((bug) => {
                  const solved = solvedDisplayDate(bug);
                  const datePart = solved.slice(0, 10);
                  const timePart = solved.slice(11, 16);
                  return (
                    <tr
                      key={bug.id}
                      className="border-b border-beige/70 last:border-b-0 hover:bg-surface-muted/60"
                    >
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs font-bold text-brand">
                        {bug.id}
                      </td>
                      <td className="max-w-[220px] px-3 py-3 text-xs font-semibold text-ink">
                        <span className="line-clamp-2">{bug.title}</span>
                      </td>
                      <td className="px-3 py-3 text-xs text-ink/80">{bug.module}</td>
                      <td className="px-3 py-3">
                        <BugSeverityBadge severity={bug.severity} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-ink/75">
                        {formatBugDateTime(datePart, timePart)}
                      </td>
                      <td className="px-3 py-3">
                        <ViewBugLink id={bug.id} />
                      </td>
                    </tr>
                  );
                })}
              </DashboardTable>
            )}
          </SectionShell>
          )}

          <SectionShell
            title="Recent Activity"
            description="Latest updates from bug activity records across HOWS."
          >
            {recentActivity.length === 0 ? (
              <EmptyState
                title="No recent activity"
                description="Activity will appear here when bugs are reported or updated."
              />
            ) : (
              <ul className="space-y-2">
                {recentActivity.map((row) => {
                  const datePart = row.at.slice(0, 10);
                  const timePart = row.at.slice(11, 16);
                  return (
                    <li
                      key={row.id}
                      className="flex flex-col gap-1 rounded-xl border border-beige bg-surface-muted/40 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink">
                          <Link
                            href={bugDetailHref(row.bugId, 'center')}
                            className="font-mono text-brand hover:underline"
                          >
                            {row.bugId}
                          </Link>
                          <span className="font-normal text-ink/50"> · </span>
                          {row.summary}
                        </p>
                      </div>
                      <p className="shrink-0 text-[10px] font-semibold text-ink/50">
                        {formatBugDateTime(datePart, timePart)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionShell>
        </>
      )}
    </div>
  );
}