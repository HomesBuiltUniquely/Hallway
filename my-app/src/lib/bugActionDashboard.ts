import type { BugActivityEvent, BugReport, BugSeverity, BugStatus } from '../types/bugs';

/** Open bugs older than this many calendar days are counted as overdue (no SLA field in DB). */
export const BUG_OVERDUE_PENDING_DAYS = 7;

const TERMINAL: BugStatus[] = ['Resolved', 'Duplicate'];

export type BugActionDashboardFilter =
  | 'critical_high'
  | 'pending_action'
  | 'overdue'
  | 'reopened'
  | 'awaiting_verification'
  | 'in_progress'
  | null;

export const RECENT_ACTIVITY_TYPES = new Set<BugActivityEvent['type']>([
  'submitted',
  'status_changed',
  'reopened',
  'marked_solved',
  'auto_resolved',
]);

export function isOpenBugStatus(status: BugStatus): boolean {
  return !TERMINAL.includes(status);
}

export function daysPending(bug: BugReport, asOf = new Date()): number {
  const reported = new Date(`${bug.reportedAt}T${bug.reportedTime || '00:00'}:00`);
  if (Number.isNaN(reported.getTime())) return 0;
  const ms = asOf.getTime() - reported.getTime();
  return Math.max(0, Math.floor(ms / (24 * 60 * 60 * 1000)));
}

export function isOverdueOpenBug(bug: BugReport, asOf = new Date()): boolean {
  if (!isOpenBugStatus(bug.status)) return false;
  if (bug.status === 'Solved') return false;
  return daysPending(bug, asOf) >= BUG_OVERDUE_PENDING_DAYS;
}

export function isCriticalOrHighOpen(bug: BugReport): boolean {
  if (!isOpenBugStatus(bug.status)) return false;
  if (bug.status === 'Solved') return false;
  return bug.severity === 'Critical' || bug.severity === 'High';
}

export function isPendingAction(bug: BugReport): boolean {
  return bug.status === 'Reported' || bug.status === 'Under Review';
}

export function needsPriorityAttention(bug: BugReport): boolean {
  if (TERMINAL.includes(bug.status)) return false;
  if (bug.status === 'Solved') return false;
  return true;
}

const SEVERITY_RANK: Record<BugSeverity, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

export function priorityQueueSort(a: BugReport, b: BugReport): number {
  const rankA = SEVERITY_RANK[a.severity];
  const rankB = SEVERITY_RANK[b.severity];
  if (rankA !== rankB) return rankA - rankB;

  const reopenedA = a.status === 'Reopened' ? 0 : 1;
  const reopenedB = b.status === 'Reopened' ? 0 : 1;
  if (reopenedA !== reopenedB) return reopenedA - reopenedB;

  const overdueA = isOverdueOpenBug(a) ? 0 : 1;
  const overdueB = isOverdueOpenBug(b) ? 0 : 1;
  if (overdueA !== overdueB) return overdueA - overdueB;

  return daysPending(b) - daysPending(a);
}

export function buildPriorityActionQueue(reports: BugReport[]): BugReport[] {
  return reports.filter(needsPriorityAttention).sort(priorityQueueSort);
}

export function buildVerificationQueue(reports: BugReport[]): BugReport[] {
  return reports
    .filter((b) => b.status === 'Solved')
    .sort((a, b) => {
      const sa = a.solvedAt || a.lastUpdatedAt;
      const sb = b.solvedAt || b.lastUpdatedAt;
      return sb.localeCompare(sa);
    });
}

export interface BugActionDashboardCounts {
  criticalHigh: number;
  pendingAction: number;
  overdue: number;
  reopened: number;
  awaitingVerification: number;
  inProgress: number;
}

export function computeBugActionDashboardCounts(reports: BugReport[]): BugActionDashboardCounts {
  let criticalHigh = 0;
  let pendingAction = 0;
  let overdue = 0;
  let reopened = 0;
  let awaitingVerification = 0;
  let inProgress = 0;

  for (const bug of reports) {
    if (isCriticalOrHighOpen(bug)) criticalHigh += 1;
    if (isPendingAction(bug)) pendingAction += 1;
    if (isOverdueOpenBug(bug)) overdue += 1;
    if (bug.status === 'Reopened') reopened += 1;
    if (bug.status === 'Solved') awaitingVerification += 1;
    if (bug.status === 'In Progress') inProgress += 1;
  }

  return {
    criticalHigh,
    pendingAction,
    overdue,
    reopened,
    awaitingVerification,
    inProgress,
  };
}

export function bugMatchesDashboardFilter(
  bug: BugReport,
  filter: BugActionDashboardFilter
): boolean {
  if (!filter) return true;
  switch (filter) {
    case 'critical_high':
      return isCriticalOrHighOpen(bug);
    case 'pending_action':
      return isPendingAction(bug);
    case 'overdue':
      return isOverdueOpenBug(bug);
    case 'reopened':
      return bug.status === 'Reopened';
    case 'awaiting_verification':
      return bug.status === 'Solved';
    case 'in_progress':
      return bug.status === 'In Progress';
    default:
      return true;
  }
}

export interface RecentBugActivityRow {
  id: string;
  bugId: string;
  at: string;
  summary: string;
  type: BugActivityEvent['type'];
}

export function buildRecentActivityFeed(
  reports: BugReport[],
  limit = 12
): RecentBugActivityRow[] {
  const rows: RecentBugActivityRow[] = [];
  for (const bug of reports) {
    for (const event of bug.activity) {
      if (!RECENT_ACTIVITY_TYPES.has(event.type)) continue;
      rows.push({
        id: `${bug.id}-${event.id}`,
        bugId: bug.id,
        at: event.at,
        summary: event.summary,
        type: event.type,
      });
    }
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

export function solvedDisplayDate(bug: BugReport): string {
  if (bug.solvedAt) {
    return bug.solvedAt.replace('T', ' ').slice(0, 16);
  }
  const solvedEvent = [...bug.activity]
    .reverse()
    .find((e) => e.type === 'marked_solved');
  if (solvedEvent) return solvedEvent.at;
  return bug.lastUpdatedAt;
}