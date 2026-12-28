import type { Pool } from 'mysql2/promise';
import type { HallwayMonthBookingDeal } from './hallwayBookingFeedFromCrm';
import {
  bookingCustomerCollapseKey,
  bookingCustomerCollapseKeyFromDeal,
  bookingLeadCollapseKey,
  bookingStoryKeyFromAnnouncement,
  bookingStoryKeyFromDeal,
  extractCustomerFromBookingContent,
} from './hallwayBookingStoryKey';
import { leadCollapseKeyFromBookingAnnouncementId } from './hallwayBookingAnnouncementKey';
import { parseAmountFromText } from './crmAnnouncementsGenerator';

function normPerson(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
}

/** Lakh display rounding (₹15.46L) vs CRM paise — allow small drift. */
export function bookingAmountsCompat(a: number, b: number): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return false;
  const diff = Math.abs(a - b);
  if (diff <= 2_000) return true;
  return diff / Math.max(a, b) <= 0.005;
}

export function matchKeysForConfirmedDeal(d: HallwayMonthBookingDeal): string[] {
  const keys = [
    bookingLeadCollapseKey(d),
    bookingCustomerCollapseKeyFromDeal(d),
    bookingStoryKeyFromDeal(d),
  ].filter(Boolean);
  return [...new Set(keys)];
}

export function matchKeysForBookingAnnouncement(input: {
  id?: string;
  title?: string;
  content?: string;
  authorName?: string | null;
}): string[] {
  const id = String(input.id || '');
  const title = String(input.title || '');
  const content = String(input.content || '');
  const author = input.authorName;
  const keys = [
    leadCollapseKeyFromBookingAnnouncementId(id),
    bookingCustomerCollapseKey(title, content, author),
    bookingStoryKeyFromAnnouncement(title, content, author),
  ].filter(Boolean);
  return [...new Set(keys)];
}

/**
 * CRM BOOKING tab + punch recognition only — never token-stage rows.
 */
export async function loadConfirmedBookingMatchKeys(pool: Pool): Promise<Set<string>> {
  const crmDb = process.env.CRM_DB_NAME || 'CRM';
  const [rows] = await pool.query<any[]>(
    `SELECT id, lead_id, lead_type, customer_name, submitted_by_name, quote_amount,
            booking_done_date, ten_percent_paid_date, booking_date, created_at
     FROM ${crmDb}.booking_token_record
     WHERE LOWER(TRIM(listing_type)) = 'booking'
       AND LOWER(TRIM(COALESCE(booking_status, ''))) NOT IN ('cancelled', 'canceled')`
  );
  const out = new Set<string>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const deal: HallwayMonthBookingDeal = {
      id: String(r.id),
      leadId: Number(r.lead_id) > 0 ? Number(r.lead_id) : null,
      leadType: String(r.lead_type || '').trim() || null,
      customerName: String(r.customer_name || '').trim(),
      assign: String(r.submitted_by_name || '').trim(),
      dealValue: Number(r.quote_amount) || 0,
      listingType: 'booking',
      bookingStatus: 'confirmed',
      listingDate: String(r.booking_done_date || r.ten_percent_paid_date || r.booking_date || '').slice(0, 10),
      bookingDoneDate: r.booking_done_date ? String(r.booking_done_date).slice(0, 10) : null,
      tenPercentPaidDate: r.ten_percent_paid_date ? String(r.ten_percent_paid_date).slice(0, 10) : null,
      tokenTakenDate: null,
      bookingDate: r.booking_date ? String(r.booking_date).slice(0, 10) : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
    };
    for (const k of matchKeysForConfirmedDeal(deal)) out.add(k);
  }
  return out;
}

export async function loadTokenStageMatchFingerprints(pool: Pool): Promise<
  Array<{ assign: string; customer: string; amount: number }>
> {
  const crmDb = process.env.CRM_DB_NAME || 'CRM';
  const [rows] = await pool.query<any[]>(
    `SELECT customer_name, submitted_by_name, quote_amount
     FROM ${crmDb}.booking_token_record
     WHERE LOWER(TRIM(listing_type)) = 'token'`
  );
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    assign: normPerson(r.submitted_by_name),
    customer: normPerson(r.customer_name),
    amount: Math.round(Number(r.quote_amount) || 0),
  }));
}

export function announcementLooksLikeTokenOnly(
  ann: { title?: string; content?: string; author_name?: string | null; authorName?: string | null },
  tokens: Array<{ assign: string; customer: string; amount: number }>,
  confirmedKeys: Set<string>
): boolean {
  const author = ann.author_name || ann.authorName;
  const keys = matchKeysForBookingAnnouncement({
    title: ann.title,
    content: ann.content,
    authorName: author,
  });
  if (keys.some((k) => confirmedKeys.has(k))) return false;

  const customer = normPerson(extractCustomerFromBookingContent(String(ann.content || '')));
  const assign = normPerson(author);
  const amount = parseAmountFromText(`${ann.title || ''} ${ann.content || ''}`).valueInr;
  if (!customer || !assign || !amount) return false;

  return tokens.some(
    (t) => t.assign === assign && t.customer === customer && bookingAmountsCompat(t.amount, amount)
  );
}

export function isConfirmedBookingFeedAnnouncement(
  ann: { id?: string; title?: string; content?: string; author_name?: string | null; authorName?: string | null },
  confirmedKeys: Set<string>
): boolean {
  const id = String(ann.id || '');
  if (!id.startsWith('crm-booking-')) return true;
  if (id.startsWith('crm-booking-token-')) return false;
  if (id.startsWith('crm-weekly-top-') || id.startsWith('crm-monthly-top-') || id.startsWith('crm-month-milestone-')) {
    return true;
  }
  const keys = matchKeysForBookingAnnouncement({
    id,
    title: ann.title,
    content: ann.content,
    authorName: ann.author_name || ann.authorName,
  });
  return keys.some((k) => confirmedKeys.has(k));
}

/**
 * Remove Hallway booking cards that are CRM token-stage only (celebrations / ghosts).
 * Keeps celebration_events rows; only clears feed announcements.
 */
export async function purgeTokenStageBookingAnnouncements(pool: Pool): Promise<number> {
  const confirmedKeys = await loadConfirmedBookingMatchKeys(pool);
  const tokens = await loadTokenStageMatchFingerprints(pool);

  const [anns] = await pool.query<any[]>(
    `SELECT id, title, content, author_name FROM announcements
     WHERE id LIKE 'crm-booking-%' AND id NOT LIKE 'crm-booking-token-%'`
  );

  // Legacy celebration token rows used crm-booking-{uuid}. After alias merges that id may
  // point at a confirmed booking card — never delete from celebration_events alone.
  const [cele] = await pool.query<any[]>(
    `SELECT announcement_id, booking_id FROM celebration_events WHERE milestone = 'token'`
  );
  const legacyTokenAnnIds = new Set(
    (Array.isArray(cele) ? cele : [])
      .map((r) => String(r.announcement_id || '').trim())
      .filter((id) => {
        if (!id.startsWith('crm-booking-') || id.startsWith('crm-booking-token-')) return false;
        // Only raw CRM row ids / uuid aliases — not lead/story/canonical survivors
        if (id.startsWith('crm-booking-lead-')) return false;
        if (id.startsWith('crm-booking-story-')) return false;
        if (id.startsWith('crm-booking-canonical-')) return false;
        return true;
      })
  );

  let removed = 0;
  for (const a of Array.isArray(anns) ? anns : []) {
    const id = String(a.id || '');
    const tokenOnly = announcementLooksLikeTokenOnly(a, tokens, confirmedKeys);
    const legacyTokenAlias = legacyTokenAnnIds.has(id) && !isConfirmedBookingFeedAnnouncement(a, confirmedKeys);
    if (!tokenOnly && !legacyTokenAlias) continue;

    await pool.query(`DELETE FROM announcements WHERE id = ?`, [id]);
    await pool.query(
      `UPDATE celebration_events
       SET announcement_id = CONCAT('crm-booking-token-', booking_id)
       WHERE announcement_id = ? AND milestone = 'token'`,
      [id]
    );
    removed += 1;
  }
  return removed;
}