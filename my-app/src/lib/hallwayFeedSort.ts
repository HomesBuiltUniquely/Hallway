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
      const wall = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
      if (wall && !/[zZ]$/i.test(s) && !/[+-]\d{2}:\d{2}$/.test(s)) {
        const t = new Date(`${wall[1]}T${wall[2]}+05:30`).getTime();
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

/** Parse `YYYY-MM-DD HH:mm:ss` (or T) → explicit IST offset ISO (`…+05:30`). */
export function istWallToOffsetIso(wall: string): string | null {
  const m = String(wall)
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!m) return null;
  const offsetIso = `${m[1]}T${m[2]}+05:30`;
  const t = new Date(offsetIso);
  if (Number.isNaN(t.getTime())) return null;
  // Keep +05:30 in the string so browsers/Vercel never treat the wall as UTC
  // (that bug showed DB 16:58 as "10:28 pm").
  return offsetIso;
}

/**
 * Convert hallway MySQL DATETIME → ISO with explicit Asia/Kolkata offset.
 * Product rule: naive DATETIME in hallway_db is IST wall-clock (first-seen in Hallway).
 *
 * Always prefer DATE_FORMAT wall strings from SQL. Returning `…+05:30` (not Z)
 * makes footer clocks correct on every host.
 */
export function createdAtIsoFromDbValue(raw: Date | string | null | undefined): string {
  if (raw == null || raw === '') {
    return istWallToOffsetIso(formatIstMysqlDatetime()) || new Date().toISOString();
  }

  if (raw instanceof Date) {
    if (!Number.isFinite(raw.getTime())) {
      return istWallToOffsetIso(formatIstMysqlDatetime()) || new Date().toISOString();
    }
    // Pool uses timezone +05:30 → Date is a real instant; print IST wall then pin offset.
    const wall = formatIstMysqlDatetime(raw);
    return istWallToOffsetIso(wall) || raw.toISOString();
  }

  const s = String(raw).trim();

  // Already our canonical offset form
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/.test(s)) {
    return s;
  }

  // Naive MySQL DATETIME / space or T without zone → IST wall
  const fromWall = istWallToOffsetIso(s);
  if (fromWall) return fromWall;

  // Legacy Zulu / other offsets: convert instant → IST wall → +05:30
  // (correct for true instants; DATE_FORMAT path should be used for DB rows).
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && (/[zZ]$/.test(s) || /[+-]\d{2}:\d{2}$/.test(s))) {
    const aware = new Date(s);
    if (!Number.isNaN(aware.getTime())) {
      return istWallToOffsetIso(formatIstMysqlDatetime(aware)) || aware.toISOString();
    }
  }

  const t = new Date(s);
  if (!Number.isNaN(t.getTime())) {
    return istWallToOffsetIso(formatIstMysqlDatetime(t)) || t.toISOString();
  }
  return istWallToOffsetIso(formatIstMysqlDatetime()) || new Date().toISOString();
}