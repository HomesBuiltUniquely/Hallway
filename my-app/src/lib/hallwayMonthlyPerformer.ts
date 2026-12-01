import { istYmdFromDate } from './hallwayWeeklyPerformer';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export type IstMonthBounds = {
  monthKey: string;
  dateFrom: string;
  dateTo: string;
  fromMs: number;
  toMs: number;
};

export type MonthlyPerformerContext = {
  displayMonthKey: string;
  scoringBounds: IstMonthBounds;
  monthlyCardId: string;
  milestoneCardId: string;
  monthLabel: string;
  cardCreatedAtIso: string;
  milestoneCreatedAtIso: string;
};

/** Full IST calendar month for a given yyyy-mm key or date. */
export function monthBoundsForKey(monthKey: string): IstMonthBounds {
  const [y, m] = monthKey.split('-').map(Number);
  const dateFrom = `${y}-${String(m).padStart(2, '0')}-01`;
  const nextMonth =
    m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const toMs = new Date(`${nextMonth}T00:00:00+05:30`).getTime() - 1;
  const dateTo = istYmdFromDate(new Date(toMs));
  return {
    monthKey,
    dateFrom,
    dateTo,
    fromMs: new Date(`${dateFrom}T00:00:00+05:30`).getTime(),
    toMs,
  };
}

/** Previous calendar month key (yyyy-mm). */
export function previousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function monthlyPerformerCardId(scoringMonthKey: string): string {
  return `crm-monthly-top-${scoringMonthKey}`;
}

export function monthMilestoneCardId(scoringMonthKey: string): string {
  return `crm-month-milestone-${scoringMonthKey}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!m || m < 1 || m > 12) return monthKey;
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** Monthly top performer + milestone cards publish 10:00 IST on the 1st of each month. */
export const MONTHLY_PERFORMER_PUBLISH_HOUR_IST = 10;

export function monthlyTopPerformerPublishAtIso(displayMonthKey: string): string {
  return `${displayMonthKey}-01T${String(MONTHLY_PERFORMER_PUBLISH_HOUR_IST).padStart(2, '0')}:00:00+05:30`;
}

/**
 * Completed calendar month = previous month; card goes live 1st @ 10am IST.
 * Example: during December, score November; id crm-monthly-top-2026-11.
 */
export function resolveMonthlyPerformerContext(now = new Date()): MonthlyPerformerContext {
  const displayMonthKey = istYmdFromDate(now).slice(0, 7);
  const scoringMonthKey = previousMonthKey(displayMonthKey);
  const scoringBounds = monthBoundsForKey(scoringMonthKey);
  const publishedAt = monthlyTopPerformerPublishAtIso(displayMonthKey);
  return {
    displayMonthKey,
    scoringBounds,
    monthlyCardId: monthlyPerformerCardId(scoringMonthKey),
    milestoneCardId: monthMilestoneCardId(scoringMonthKey),
    monthLabel: formatMonthLabel(scoringMonthKey),
    cardCreatedAtIso: publishedAt,
    milestoneCreatedAtIso: `${displayMonthKey}-01T09:59:00+05:30`,
  };
}

/** False before 10:00 IST on the 1st (feed + DB insert gate). */
export function shouldPublishMonthlyTopPerformerCard(now = new Date()): boolean {
  const displayMonthKey = istYmdFromDate(now).slice(0, 7);
  const publishMs = new Date(monthlyTopPerformerPublishAtIso(displayMonthKey)).getTime();
  return Number.isFinite(publishMs) && now.getTime() >= publishMs;
}

export function isVisibleMonthlyTopPerformerCardId(id: string, now = new Date()): boolean {
  if (!String(id || '').startsWith('crm-monthly-top-')) return true;
  const m = String(id).match(/^crm-monthly-top-(\d{4}-\d{2})$/);
  if (!m) return false;
  const { scoringBounds, monthlyCardId } = resolveMonthlyPerformerContext(now);
  if (id !== monthlyCardId) return false;
  return shouldPublishMonthlyTopPerformerCard(now);
}

/** Badge copy for coalesce on deal cards. */
export function leadingMonthBadge(scoringMonthKey: string): string {
  const [y, m] = scoringMonthKey.split('-').map(Number);
  const name = m >= 1 && m <= 12 ? MONTH_NAMES[m - 1] : scoringMonthKey;
  return `Leading ${name}`;
}