import type { Pool } from 'mysql2/promise';
import type { HallwayMonthBookingDeal } from './hallwayBookingFeedFromCrm';
import { leadCollapseKeyFromBookingAnnouncementId } from './hallwayBookingAnnouncementKey';
import { bookingLeadCollapseKey } from './hallwayBookingStoryKey';

function isYmd(raw?: string | null): raw is string {
  return Boolean(raw && /^\d{4}-\d{2}-\d{2}$/.test(String(raw).slice(0, 10)));
}

export function minYmd(a?: string | null, b?: string | null): string {
  const aa = isYmd(a) ? a.slice(0, 10) : '';
  const bb = isYmd(b) ? b.slice(0, 10) : '';
  if (!aa) return bb;
  if (!bb) return aa;
  return aa <= bb ? aa : bb;
}

/** Never move a persisted recognition day later (CRM re-entry must not leave the scored week). */
export function freezeRecognitionYmd(
  existingYmd?: string | null,
  incomingYmd?: string | null
): string {
  return minYmd(existingYmd, incomingYmd);
}

/**
 * lead:mlead:1582 → earliest Hallway recognition ymd from announcements.
 */
export async function loadFrozenBookingRecognitionByLead(
  pool: Pool
): Promise<Map<string, string>> {
  const [rows] = await pool.query<any[]>(
    `SELECT id, timestamp_text,
            DATE_FORMAT(created_at, '%Y-%m-%d') AS created_ymd
     FROM announcements
     WHERE id LIKE 'crm-booking-lead-%'
        OR id LIKE 'crm-booking-story-%'
        OR id LIKE 'crm-booking-canonical-%'`
  );
  const out = new Map<string, string>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const leadKey = leadCollapseKeyFromBookingAnnouncementId(String(r.id || ''));
    if (!leadKey) continue;
    const frozen = minYmd(r.timestamp_text, r.created_ymd);
    if (!frozen) continue;
    const prev = out.get(leadKey);
    out.set(leadKey, prev ? minYmd(prev, frozen) : frozen);
  }
  return out;
}

/** Apply Hallway-frozen recognition onto CRM deals (earliest wins). */
export function applyFrozenRecognitionToDeals(
  deals: HallwayMonthBookingDeal[],
  freezeByLead: Map<string, string>
): HallwayMonthBookingDeal[] {
  if (!freezeByLead.size) return deals;
  return deals.map((d) => {
    const leadKey = bookingLeadCollapseKey(d);
    const frozen = leadKey ? freezeByLead.get(leadKey) : undefined;
    if (!frozen) return d;
    const next = freezeRecognitionYmd(frozen, d.listingDate);
    if (!next || next === d.listingDate) return d;
    return {
      ...d,
      listingDate: next,
      bookingDoneDate: next,
    };
  });
}

/**
 * Repair booking rows whose CRM re-entry pushed timestamp_text after first Hallway sighting.
 * Returns number of rows updated.
 */
export async function repairBookingRecognitionMovedLater(pool: Pool): Promise<number> {
  const [rows] = await pool.query<any[]>(
    `SELECT id, timestamp_text,
            DATE_FORMAT(created_at, '%Y-%m-%d') AS created_ymd
     FROM announcements
     WHERE id LIKE 'crm-booking-%'
       AND id NOT LIKE 'crm-booking-token-%'
       AND timestamp_text REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`
  );
  let updated = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    const ts = String(r.timestamp_text || '').slice(0, 10);
    const created = String(r.created_ymd || '').slice(0, 10);
    if (!isYmd(ts) || !isYmd(created)) continue;
    if (created >= ts) continue;
    await pool.query(`UPDATE announcements SET timestamp_text = ? WHERE id = ?`, [created, r.id]);
    updated += 1;
  }
  return updated;
}