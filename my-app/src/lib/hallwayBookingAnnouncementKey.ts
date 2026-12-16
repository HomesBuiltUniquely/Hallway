import { createHash } from 'node:crypto';
import { amountsClose } from './hallwayFeedCoalesce';

export type BookingKeyInput = {
  leadId?: number | string | null;
  leadType?: string | null;
  listingDateYmd: string;
  assign?: string | null;
  customerName?: string | null;
  dealValueInr?: number | null;
};

function normLeadType(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
}

function normPerson(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
}

/** Stable business key for one recognised booking story (same lead + recognition day). */
export function bookingCanonicalKey(input: BookingKeyInput): string {
  const ymd = String(input.listingDateYmd || '').slice(0, 10);
  const leadId = Number(input.leadId);
  const leadType = normLeadType(input.leadType);
  if (Number.isFinite(leadId) && leadId > 0 && leadType) {
    return `lead:${leadType}:${leadId}:${ymd}`;
  }
  const assign = normPerson(input.assign);
  const customer = normPerson(input.customerName);
  const inr = Math.round(Number(input.dealValueInr) || 0);
  const fp = `${assign}|${customer}|${inr}|${ymd}`;
  const hash = createHash('sha256').update(fp).digest('hex').slice(0, 20);
  return `fp:${hash}`;
}

export function legacyBookingAnnouncementId(bookingRecordId: string | number): string {
  return `crm-booking-${String(bookingRecordId).trim()}`;
}

const LEGACY_NUMERIC_ID = /^crm-booking-\d+$/;
const TOKEN_PREFIX = 'crm-booking-token-';

export function isLegacyNumericBookingAnnouncementId(id: string): boolean {
  return LEGACY_NUMERIC_ID.test(String(id || '').trim());
}

/** Stable feed + DB ids (lead slug, fingerprint hash, or story hash). */
export function isCanonicalBookingAnnouncementId(id: string): boolean {
  const s = String(id || '').trim();
  if (!s.startsWith('crm-booking-') || s.startsWith(TOKEN_PREFIX)) return false;
  return (
    s.startsWith('crm-booking-lead-') ||
    s.startsWith('crm-booking-canonical-') ||
    s.startsWith('crm-booking-story-')
  );
}

/** Legacy CRM row id, UUID, or any non-stable crm-booking id. */
export function isAliasBookingAnnouncementId(id: string): boolean {
  const s = String(id || '').trim();
  if (!s.startsWith('crm-booking-') || s.startsWith(TOKEN_PREFIX)) return false;
  return !isCanonicalBookingAnnouncementId(s);
}

export function bookingStoryAnnouncementId(storyKey: string): string {
  const hash = String(storyKey || '')
    .replace(/^story:/, '')
    .trim();
  if (!hash) {
    return `crm-booking-canonical-${createHash('sha256').update('empty-story').digest('hex').slice(0, 20)}`;
  }
  return `crm-booking-story-${hash}`;
}

/** VARCHAR(191)-safe stable feed + DB id. */
export function bookingCanonicalAnnouncementId(canonicalKey: string): string {
  const key = String(canonicalKey || '').trim();
  if (!key) {
    return `crm-booking-canonical-${createHash('sha256').update('empty').digest('hex').slice(0, 20)}`;
  }
  if (key.startsWith('lead:')) {
    const slug = key
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase();
    const id = `crm-booking-${slug}`;
    if (id.length <= 191) return id;
  }
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 24);
  return `crm-booking-canonical-${hash}`;
}

/** `crm-booking-lead-mlead-1334-2026-12-15` → `lead:mlead:1334` (ignores recognition day). */
export function leadCollapseKeyFromBookingAnnouncementId(id: string): string {
  const s = String(id || '').trim();
  if (!s.startsWith('crm-booking-lead-')) return '';
  const slug = s.slice('crm-booking-lead-'.length);
  const m = slug.match(/^(.+)-(\d{4}-\d{2}-\d{2})$/);
  if (!m) return '';
  const withoutDate = m[1];
  const parts = withoutDate.split('-');
  const leadNum = parts[parts.length - 1];
  if (!/^\d+$/.test(leadNum)) return '';
  const leadType = parts.slice(0, -1).join('_').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
  if (!leadType) return '';
  return `lead:${leadType}:${leadNum}`;
}

export function parseLegacyBookingRecordIdFromAnnouncementId(id: string): number | null {
  const m = String(id || '')
    .trim()
    .match(/^crm-booking-(\d+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function amountsMatchForFingerprint(a: number, b: number): boolean {
  return amountsClose(a, b);
}