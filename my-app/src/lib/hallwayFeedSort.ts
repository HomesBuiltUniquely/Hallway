import type { FeedPost } from '../types/index';

/** Hallway feed order = first-seen time in IST (announcements.created_at). */
export function hallwayCreatedAtMs(post: { createdAt?: string | Date | null; id?: string }): number {
  const raw = post?.createdAt;
  if (raw) {
    if (raw instanceof Date) {
      const t = raw.getTime();
      if (Number.isFinite(t)) return t;
    }
    const s = String(raw).trim();
    if (s) {
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
        const t = new Date(s.replace(' ', 'T') + '+05:30').getTime();
        if (Number.isFinite(t)) return t;
      }
      const t = new Date(s).getTime();
      if (Number.isFinite(t)) return t;
    }
  }
  const id = String(post?.id || '');
  if (id.startsWith('post-')) {
    const num = Number(id.replace('post-', ''));
    if (Number.isFinite(num)) return num;
  }
  return 0;
}

/** Newest first; ties broken by id (desc). */
export function compareFeedPostsNewestFirst(a: FeedPost, b: FeedPost): number {
  const diff = hallwayCreatedAtMs(b) - hallwayCreatedAtMs(a);
  if (diff !== 0) return diff;
  return String(b.id).localeCompare(String(a.id));
}

export function sortFeedPostsNewestFirst<T extends FeedPost>(posts: T[]): T[] {
  return [...posts].sort(compareFeedPostsNewestFirst);
}

export function isBoardPeriodCardId(id?: string): boolean {
  const s = String(id || '');
  return (
    s.startsWith('crm-weekly-top-') ||
    s.startsWith('crm-monthly-top-') ||
    s.startsWith('crm-month-milestone-')
  );
}

/** Board cards (week/month/milestone) sort by canonical publish time, not early DB inserts. */
export function hallwayFeedMergedCreatedAt(
  id: string,
  synthetic?: string | null,
  db?: string | null,
  local?: string | null
): string | undefined {
  if (isBoardPeriodCardId(id) && synthetic) {
    const c = new Date(synthetic).getTime();
    if (Number.isFinite(c)) {
      const d = db ? new Date(db).getTime() : NaN;
      const l = local ? new Date(local).getTime() : NaN;
      const bestPersisted = Math.max(
        Number.isFinite(d) ? d : 0,
        Number.isFinite(l) ? l : 0
      );
      if (c >= bestPersisted) return synthetic;
    }
  }
  return db ?? local ?? synthetic ?? undefined;
}

/**
 * Format an instant as Hallway MySQL DATETIME (Asia/Kolkata wall-clock).
 * Always pass this string to INSERT/UPDATE — never rely on the driver TZ for Date objects.
 */
export function formatIstMysqlDatetime(input?: Date | string | number | null): string {
  const d =
    input == null
      ? new Date()
      : input instanceof Date
        ? input
        : new Date(input);
  const when = Number.isNaN(d.getTime()) ? new Date() : d;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(when);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

/**
 * Convert hallway MySQL DATETIME → ISO.
 * Product convention: naive DATETIME is Asia/Kolkata wall-clock (not UTC).
 * Prefer dateStrings from the pool; if a Date sneaks through, still emit ISO.
 */
export function createdAtIsoFromDbValue(raw: Date | string | null | undefined): string {
  if (raw == null || raw === '') return new Date().toISOString();

  if (raw instanceof Date) {
    const t = raw.getTime();
    if (Number.isFinite(t)) return raw.toISOString();
    return new Date().toISOString();
  }

  const s = String(raw).trim();
  // Already ISO / offset-aware
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(s)) {
    const aware = new Date(s);
    if (!Number.isNaN(aware.getTime())) return aware.toISOString();
  }

  const wall = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (wall) {
    const t = new Date(`${wall[1]}T${wall[2]}+05:30`);
    if (!Number.isNaN(t.getTime())) return t.toISOString();
  }

  const t = new Date(s);
  if (!Number.isNaN(t.getTime())) return t.toISOString();
  return new Date().toISOString();
}