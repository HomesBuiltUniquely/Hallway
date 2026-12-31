import type { BugModule, BugReport, BugSeverity, BugStatus } from '../types/bugs';

export type EmployeeBugDatePreset = 'all' | '7' | '30' | '1m' | '3m' | 'custom';

export interface BugListFilters {
  status: BugStatus | 'All' | 'Open';
  module: BugModule | 'All';
  severity: BugSeverity | 'All';
  search: string;
  datePreset: EmployeeBugDatePreset;
  dateFrom: string;
  dateTo: string;
}

export const EMPTY_BUG_FILTERS: BugListFilters = {
  status: 'All',
  module: 'All',
  severity: 'All',
  search: '',
  datePreset: 'all',
  dateFrom: '',
  dateTo: '',
};

export function filterBugReports(
  reports: BugReport[],
  filters: BugListFilters,
  searchFields: Array<'id' | 'title' | 'reporter'>
): BugReport[] {
  const query = filters.search.trim().toLowerCase();

  return reports.filter((bug) => {
    if (filters.status === 'Open') {
      if (bug.status !== 'Reported' && bug.status !== 'Under Review') return false;
    } else if (filters.status !== 'All' && bug.status !== filters.status) return false;
    if (filters.module !== 'All' && bug.module !== filters.module) return false;
    if (filters.severity !== 'All' && bug.severity !== filters.severity) return false;
    const reportedDate = bug.reportedAt.slice(0, 10);
    if (filters.dateFrom && reportedDate < filters.dateFrom) return false;
    if (filters.dateTo && reportedDate > filters.dateTo) return false;
    if (!query) return true;

    return searchFields.some((field) => {
      if (field === 'id') return bug.id.toLowerCase().includes(query);
      if (field === 'title') return bug.title.toLowerCase().includes(query);
      return bug.reporter.toLowerCase().includes(query);
    });
  });
}

export function countBugsByModule(reports: BugReport[]) {
  const tallies = new Map<string, number>();
  reports.forEach((bug) => {
    tallies.set(bug.module, (tallies.get(bug.module) || 0) + 1);
  });
  return Array.from(tallies.entries())
    .map(([module, count]) => ({ module, count }))
    .sort((a, b) => b.count - a.count);
}

export function countBugsByStatus(reports: BugReport[]) {
  return {
    Reported: reports.filter((bug) => bug.status === 'Reported').length,
    'Under Review': reports.filter((bug) => bug.status === 'Under Review').length,
    'In Progress': reports.filter((bug) => bug.status === 'In Progress').length,
    Solved: reports.filter((bug) => bug.status === 'Solved').length,
    Reopened: reports.filter((bug) => bug.status === 'Reopened').length,
    Resolved: reports.filter((bug) => bug.status === 'Resolved').length,
    Duplicate: reports.filter((bug) => bug.status === 'Duplicate').length,
  };
}

export function formatBugDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatBugDateTime(dateValue: string, timeValue?: string): string {
  const dateLabel = formatBugDate(dateValue);
  const time = (timeValue || dateValue.slice(11, 16) || '').trim();
  return time ? `${dateLabel}, ${time}` : dateLabel;
}

export function bugDetailHref(id: string, from: 'center' | 'all'): string {
  return `/support/bugs/${id}?from=${from}`;
}

/** Accepts `BUG-1043`, `bug-1043`, or `1043` and returns canonical `BUG-####`. */
export function normalizeBugTicketId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const compact = trimmed.replace(/\s+/g, '');
  if (/^\d+$/.test(compact)) return `BUG-${compact}`;
  const upper = compact.toUpperCase();
  if (/^BUG-\d+$/.test(upper)) return upper;
  return upper;
}

export type EmployeeBugStatusFilter = BugStatus | 'All' | 'Open';

export interface EmployeeBugListFilters {
  search: string;
  /** Set by KPI cards; not shown as a separate filter control. */
  status: EmployeeBugStatusFilter;
  severity: BugSeverity | 'All';
  datePreset: EmployeeBugDatePreset;
  dateFrom: string;
  dateTo: string;
}

export function employeeDateRangeFromPreset(
  preset: EmployeeBugDatePreset
): { dateFrom: string; dateTo: string } {
  if (preset === 'all') return { dateFrom: '', dateTo: '' };
  const end = new Date();
  const start = new Date();
  if (preset === '7') {
    start.setDate(end.getDate() - 7);
  } else if (preset === '30') {
    start.setDate(end.getDate() - 30);
  } else if (preset === '1m') {
    start.setMonth(end.getMonth() - 1);
  } else if (preset === '3m') {
    start.setMonth(end.getMonth() - 3);
  } else {
    return { dateFrom: '', dateTo: '' };
  }
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { dateFrom: iso(start), dateTo: iso(end) };
}

export function filterEmployeeBugReports(
  reports: BugReport[],
  filters: EmployeeBugListFilters
): BugReport[] {
  const query = filters.search.trim().toLowerCase();

  return reports.filter((bug) => {
    if (filters.status === 'Open') {
      if (bug.status !== 'Reported' && bug.status !== 'Under Review') return false;
    } else if (filters.status !== 'All' && bug.status !== filters.status) {
      return false;
    }
    if (filters.severity !== 'All' && bug.severity !== filters.severity) return false;
    const reportedDate = bug.reportedAt.slice(0, 10);
    if (filters.dateFrom && reportedDate < filters.dateFrom) return false;
    if (filters.dateTo && reportedDate > filters.dateTo) return false;
    if (!query) return true;
    return (
      bug.id.toLowerCase().includes(query) || bug.title.toLowerCase().includes(query)
    );
  });
}

export type EmployeeBugKpiKey =
  | 'total'
  | 'reported'
  | 'underReview'
  | 'inProgress'
  | 'solved'
  | 'resolved'
  | 'reopened'
  | 'duplicate';

export const EMPTY_EMPLOYEE_BUG_FILTERS: EmployeeBugListFilters = {
  search: '',
  status: 'All',
  severity: 'All',
  datePreset: 'all',
  dateFrom: '',
  dateTo: '',
};

export const EMPLOYEE_BUG_DATE_PRESET_OPTIONS: {
  value: EmployeeBugDatePreset;
  label: string;
}[] = [
  { value: 'all', label: 'All time' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '1m', label: 'Last 1 month' },
  { value: '3m', label: 'Last 3 months' },
  { value: 'custom', label: 'Custom range' },
];

export function employeeBugKpiKeyFromStatus(
  status: EmployeeBugStatusFilter | BugListFilters['status']
): EmployeeBugKpiKey | null {
  switch (status) {
    case 'All':
      return 'total';
    case 'Reported':
      return 'reported';
    case 'Under Review':
      return 'underReview';
    case 'In Progress':
      return 'inProgress';
    case 'Solved':
      return 'solved';
    case 'Resolved':
      return 'resolved';
    case 'Reopened':
      return 'reopened';
    case 'Duplicate':
      return 'duplicate';
    default:
      return null;
  }
}

export function employeeBugKpiStatusFilter(key: EmployeeBugKpiKey): EmployeeBugStatusFilter {
  switch (key) {
    case 'total':
      return 'All';
    case 'reported':
      return 'Reported';
    case 'underReview':
      return 'Under Review';
    case 'inProgress':
      return 'In Progress';
    case 'solved':
      return 'Solved';
    case 'resolved':
      return 'Resolved';
    case 'reopened':
      return 'Reopened';
    case 'duplicate':
      return 'Duplicate';
    default:
      return 'All';
  }
}

export function countEmployeeBugSummary(reports: BugReport[]) {
  return {
    total: reports.length,
    open: reports.filter(
      (b) => b.status === 'Reported' || b.status === 'Under Review'
    ).length,
    inProgress: reports.filter((b) => b.status === 'In Progress').length,
    solved: reports.filter((b) => b.status === 'Solved' || b.status === 'Resolved').length,
    reopened: reports.filter((b) => b.status === 'Reopened').length,
  };
}
