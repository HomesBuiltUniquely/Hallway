export function istYmd(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function istMonthBounds() {
  const today = istYmd();
  const [year, month] = today.split('-');
  return { dateFrom: `${year}-${month}-01`, dateTo: today };
}

export function milestoneLabel(item: { name?: string; key?: string }): string {
  return item.name || item.key || 'Unknown';
}

export function progressWidth(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return '0%';
  return `${Math.max(0, Math.min(100, Number(value)))}%`;
}

export function getYesterdayYmd(): string {
  const now = new Date();
  const todayYmd = istYmd(now);
  const [y, m, d] = todayYmd.split('-').map(Number);
  const istDateObj = new Date(y, m - 1, d);
  istDateObj.setDate(istDateObj.getDate() - 1);
  return istYmd(istDateObj);
}

/**
 * Footer clock on feed cards, e.g. `4:58 pm` in IST.
 * Hallway first-seen = IST wall digits in the payload. Never TZ-shift those
 * digits (legacy `16:58Z` / `+00:00` stuffing used to show "10:28 pm").
 */
export function formatIstClockTime(dateInput?: string | Date | null): string | null {
  if (!dateInput) return null;
  if (typeof dateInput === 'string') {
    const s = dateInput.trim();
    const wall = s.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::\d{2})?/);
    if (wall) {
      const hour = Number(wall[2]);
      const minute = wall[3];
      if (Number.isFinite(hour) && hour >= 0 && hour <= 23) {
        const h12 = hour % 12 || 12;
        const ampm = hour < 12 ? 'am' : 'pm';
        return `${h12}:${minute} ${ampm}`;
      }
    }
  }
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatRelativeTime(dateInput?: string | Date | null): string {
  if (!dateInput) return 'Just now';
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(date.getTime())) {
    return typeof dateInput === 'string' ? dateInput : 'Just now';
  }

  const yesterdayYmd = getYesterdayYmd();
  const itemYmd = istYmd(date);

  if (itemYmd === yesterdayYmd) {
    return 'Yesterday';
  }

  const diffMs = Date.now() - date.getTime();
  // Tiny clock skew → Just now. Large "future" usually means a TZ mis-parse; still show relative from abs.
  if (diffMs < 0) {
    if (diffMs > -120_000) return 'Just now';
    // Fall through using absolute age so "Just now" is not sticky for hours.
  }
  const ageMs = Math.abs(diffMs);
  if (ageMs < 45_000) return 'Just now';
  const diffMinutes = Math.floor(ageMs / 60_000);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24 && itemYmd === istYmd()) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Comment times must use createdAt — DB often freezes timestamp_text as "Just now"
 * from the celebration Congratulate action.
 */
export function formatCommentTime(
  createdAt?: string | Date | null,
  frozenTimestamp?: string | null
): string {
  if (createdAt) {
    const parsed = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
    if (!isNaN(parsed.getTime())) return formatRelativeTime(parsed);
  }
  const fb = String(frozenTimestamp || '').trim();
  if (!fb || /^just\s*now$/i.test(fb)) return 'Just now';
  const asDate = new Date(fb);
  if (!isNaN(asDate.getTime())) return formatRelativeTime(asDate);
  return fb;
}

export function isTodayOrYesterday(
  dateInput?: string | Date | null,
  fallbackTimestamp?: string | null
): boolean {
  const now = new Date();
  const todayYmd = istYmd(now);
  const yesterdayYmd = getYesterdayYmd();

  if (dateInput) {
    const parsed = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    if (!isNaN(parsed.getTime())) {
      const itemYmd = istYmd(parsed);
      return itemYmd === todayYmd || itemYmd === yesterdayYmd;
    }
  }

  if (fallbackTimestamp) {
    const lower = fallbackTimestamp.trim().toLowerCase();
    if (
      lower.includes('just now') ||
      lower.includes('live') ||
      lower.includes('min') ||
      lower.includes('sec') ||
      lower.includes('hour') ||
      lower.includes('today') ||
      lower.includes('yesterday') ||
      lower === '1d ago' ||
      lower === '1 day ago'
    ) {
      return true;
    }
    if (
      /\b([2-9]|\d{2,})\s*(d|day|days|w|week|weeks|m|month|months|y|year|years)\s*ago\b/i.test(lower) ||
      /\b([2-9]|\d{2,})d\b/i.test(lower)
    ) {
      return false;
    }
  }

  return true;
}

export function cleanPostContent(text?: string | null): string {
  if (!text) return '';
  return text
    .replace(/\s*Synced directly from CRM.*?\./gi, '')
    .replace(/\s*Synced directly from CRM sales_targets\.?/gi, '')
    .trim();
}

/**
 * Cleanly formats a raw username, email, or handle into a proper human display name.
 * e.g. "sachin_shekar" -> "Sachin Shekar"
 *      "somashekar_v" -> "Somashekar V"
 *      "sachin.shekar@hubinterior.com" -> "Sachin Shekar"
 *      "ranjith" -> "Ranjith"
 */
export function formatPersonName(raw?: string | null): string {
  if (!raw) return 'User';
  let clean = raw.trim();

  // Strip email domain if provided: e.g. sachin_shekar@hubinterior.com -> sachin_shekar
  if (clean.includes('@')) {
    clean = clean.split('@')[0];
  }

  // Replace underscores, dots, and hyphens with spaces: sachin_shekar -> sachin shekar
  clean = clean.replace(/[_\.\-]+/g, ' ').trim();

  // Title-case each word: "sachin shekar" -> "Sachin Shekar"
  return (
    clean
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ') || 'User'
  );
}

/**
 * Returns a warm first name or friendly name for dashboard greetings.
 * e.g. "sachin_shekar" -> "Sachin"
 *      "Sachin Shekar" -> "Sachin"
 *      "Ranjith" -> "Ranjith"
 *      "Super Admin" -> "Admin"
 */
export function getGreetingName(raw?: string | null): string {
  const formatted = formatPersonName(raw);
  if (!formatted || formatted.toLowerCase() === 'user') return 'there';
  if (formatted.toLowerCase().includes('admin')) return 'Admin';
  const first = formatted.split(' ')[0];
  return first || formatted;
}

/**
 * Computes the time-of-day greeting based on the current local hour.
 * - 04:00 to 11:59: "Good morning"
 * - 12:00 to 16:59: "Good afternoon"
 * - 17:00 to 03:59: "Good evening"
 */
export function getTimeBasedGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 12) {
    return 'Good morning';
  }
  if (hour >= 12 && hour < 17) {
    return 'Good afternoon';
  }
  return 'Good evening';
}

/**
 * Returns exact formatted Indian Standard Time (IST / UTC+05:30) timestamp.
 * e.g. "12 Oct 2026, 4:30 PM IST" or "Today, 4:30 PM IST"
 */
export function formatExactIstTimestamp(dateInput?: string | Date | null): string {
  if (!dateInput) return 'Today IST';
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return typeof dateInput === 'string' ? dateInput : 'Today IST';

  const now = new Date();
  const isToday = istYmd(now) === istYmd(d);
  const isYesterday = getYesterdayYmd() === istYmd(d);

  const timeStr = d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  if (isToday) {
    return `Today, ${timeStr} IST`;
  }
  if (isYesterday) {
    return `Yesterday, ${timeStr} IST`;
  }

  const dateStr = d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return `${dateStr}, ${timeStr} IST`;
}

/**
 * Returns exact date in Indian Standard Time (e.g. "13 Oct 2026")
 */
export function formatExactDateIst(dateInput = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** IST calendar date as YYYY-MM-DD (e.g. "2026-10-14") — TODAY widget header */
export function formatIsoDateIst(dateInput = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value || '';
  const m = parts.find((p) => p.type === 'month')?.value || '';
  const day = parts.find((p) => p.type === 'day')?.value || '';
  return `${y}-${m}-${day}`;
}

/**
 * Returns both exact IST timestamp and relative time for feed posts & notifications
 */
export function formatTimestampWithContext(dateInput?: string | Date | null): {
  exact: string;
  relative: string;
  full: string;
} {
  const relative = formatRelativeTime(dateInput);
  const exact = formatExactIstTimestamp(dateInput);
  return {
    exact,
    relative,
    full: `${exact} · ${relative}`,
  };
}

/**
 * Returns grouping category for notification timestamps: TODAY, YESTERDAY, or EARLIER
 */
export function getNotificationDayGroup(
  dateInput?: string | Date | null
): 'TODAY' | 'YESTERDAY' | 'EARLIER' {
  if (!dateInput) return 'TODAY';
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return 'TODAY';
  const todayYmd = istYmd(new Date());
  const yesterdayYmd = getYesterdayYmd();
  const itemYmd = istYmd(d);
  if (itemYmd === todayYmd) return 'TODAY';
  if (itemYmd === yesterdayYmd) return 'YESTERDAY';
  return 'EARLIER';
}
