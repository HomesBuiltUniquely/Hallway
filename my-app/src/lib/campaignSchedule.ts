/** IST date boundaries for active_campaign rail visibility. */

const IST = 'Asia/Kolkata';

export type CampaignScheduleFields = {
  isActive: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
};

/** Calendar date YYYY-MM-DD in IST. */
export function todayIstYmd(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function normYmd(raw?: string | null): string {
  const v = String(raw || '').trim();
  if (!v) return '';
  const day = v.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
}

/** True when campaign should appear on the home rail (live + in schedule window). */
export function isCampaignVisibleOnRail(
  campaign: CampaignScheduleFields,
  now: Date = new Date()
): boolean {
  if (!campaign.isActive) return false;
  const today = todayIstYmd(now);
  const start = normYmd(campaign.startsAt);
  const end = normYmd(campaign.endsAt);
  if (start && start > today) return false;
  if (end && end < today) return false;
  return true;
}

export const CAMPAIGN_AUDIENCES = ['All hubs', 'HBR', 'JP Nagar'] as const;
export type CampaignAudience = (typeof CAMPAIGN_AUDIENCES)[number];

export function normalizeCampaignAudience(raw?: string | null): CampaignAudience {
  const v = String(raw || '').trim();
  if (v === 'HBR' || v === 'JP Nagar') return v;
  return 'All hubs';
}

/** Show campaign when audience is company-wide or matches viewer hub. */
export function matchesCampaignAudience(
  campaignAudience: string | null | undefined,
  viewerAudience?: string | null
): boolean {
  const aud = normalizeCampaignAudience(campaignAudience);
  if (aud === 'All hubs') return true;
  const viewer = String(viewerAudience || '').trim();
  if (!viewer) return true;
  if (viewer === aud) return true;
  const lower = viewer.toLowerCase();
  if (aud === 'HBR' && (lower.includes('hbr') || lower.includes('hebbal'))) return true;
  if (aud === 'JP Nagar' && lower.includes('jp')) return true;
  return false;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatCampaignScheduleLine(
  endsAt?: string | null,
  audience?: string | null
): string {
  const end = normYmd(endsAt);
  const aud = normalizeCampaignAudience(audience);
  const until = end
    ? (() => {
        const p = end.split('-');
        const d = Number(p[2]);
        const m = MONTHS[Number(p[1]) - 1] || p[1];
        return `Until ${d} ${m}`;
      })()
    : 'No end date';
  return `${until} · ${aud}`;
}

export function validateHttpsButtonLink(raw?: string | null): string {
  const v = String(raw || '').trim();
  if (!v) return '';
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:') {
      throw new Error('Link must use https://');
    }
    return u.toString();
  } catch {
    throw new Error('Invalid button link');
  }
}