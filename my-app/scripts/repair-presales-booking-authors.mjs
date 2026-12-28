/**
 * Re-credit crm-booking-* announcements that still show PRESALES authors
 * (Alice / Nithya / Uma S) using sales submitter / non-presales lead assignee.
 *
 * Canonical ids look like: crm-booking-lead-addlead-1834-2026-07-13
 */
import { getPool } from '../src/lib/db.ts';
import {
  resolveBookingAssigneeMap,
  bookingAssignForRow,
  loadCrmPresalesPersonKeys,
  isPresalesBookingCredit,
  bookingPersonKey,
} from '../src/lib/hallwayBookingFeedFromCrm.ts';
import { formatPersonName } from '../src/lib/hallwayDisplay.ts';

const pool = getPool();
const crmDb = process.env.CRM_DB_NAME || 'CRM';
const presalesKeys = await loadCrmPresalesPersonKeys(crmDb);

const [anns] = await pool.query(
  `SELECT id, title, content, author_name, author_team
   FROM announcements
   WHERE id LIKE 'crm-booking-%'
     AND id NOT LIKE 'crm-booking-token-%'`
);

const bad = anns.filter((a) => isPresalesBookingCredit(a.author_name, presalesKeys));
console.log(`presales-authored booking cards: ${bad.length}`);
console.log(
  'sample ids:',
  bad.slice(0, 8).map((a) => ({ id: a.id, author: a.author_name }))
);

if (bad.length === 0) {
  await pool.end();
  process.exit(0);
}

function parseLeadStoryId(id) {
  const m = String(id || '').match(
    /^crm-booking-lead-([a-z0-9]+)-(\d+)-(\d{4}-\d{2}-\d{2})$/i
  );
  if (!m) return null;
  return { leadType: m[1].toLowerCase(), leadId: Number(m[2]), ymd: m[3] };
}

function bookingIdFromAnnouncementId(id) {
  const m = String(id || '').match(/^crm-booking-(\d+)$/);
  return m ? Number(m[1]) : null;
}

const leadKeys = [];
const bookingIds = [];
for (const ann of bad) {
  const story = parseLeadStoryId(ann.id);
  if (story) leadKeys.push(story);
  const bid = bookingIdFromAnnouncementId(ann.id);
  if (bid) bookingIds.push(bid);
}

let rows = [];
if (bookingIds.length > 0) {
  const placeholders = bookingIds.map(() => '?').join(',');
  const [found] = await pool.query(
    `SELECT id, lead_id, lead_type, customer_name, submitted_by_name, quote_amount
     FROM ${crmDb}.booking_token_record
     WHERE id IN (${placeholders})`,
    bookingIds
  );
  rows = Array.isArray(found) ? found : [];
}

if (leadKeys.length > 0) {
  // Pull candidate bookings for those leads
  const orParts = [];
  const params = [];
  for (const k of leadKeys) {
    orParts.push(`(lead_id = ? AND LOWER(REPLACE(REPLACE(TRIM(lead_type),' ',''),'_','')) = ?)`);
    params.push(k.leadId, k.leadType.replace(/[\s_-]+/g, ''));
  }
  const [found] = await pool.query(
    `SELECT id, lead_id, lead_type, customer_name, submitted_by_name, quote_amount,
            booking_done_date, ten_percent_paid_date, booking_date, created_at
     FROM ${crmDb}.booking_token_record
     WHERE LOWER(TRIM(listing_type)) = 'booking'
       AND LOWER(TRIM(COALESCE(booking_status,''))) NOT IN ('cancelled','canceled')
       AND (${orParts.join(' OR ')})`,
    params
  );
  for (const r of Array.isArray(found) ? found : []) {
    if (!rows.some((x) => Number(x.id) === Number(r.id))) rows.push(r);
  }
}

console.log(`CRM booking rows loaded: ${rows.length}`);
const { map, presalesKeys: keys } = await resolveBookingAssigneeMap(rows, crmDb);

function normalizeLeadType(t) {
  return String(t || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function pickRowForAnn(ann) {
  const bid = bookingIdFromAnnouncementId(ann.id);
  if (bid) {
    const hit = rows.find((r) => Number(r.id) === bid);
    if (hit) return hit;
  }
  const story = parseLeadStoryId(ann.id);
  if (!story) return null;
  const matches = rows.filter(
    (r) =>
      Number(r.lead_id) === story.leadId &&
      normalizeLeadType(r.lead_type) === story.leadType
  );
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];
  // Prefer row whose recognition day matches story ymd
  const byDate = matches.find((r) => {
    const days = [r.booking_done_date, r.ten_percent_paid_date, r.booking_date]
      .map((d) => (d ? String(d).slice(0, 10) : null))
      .filter(Boolean);
    return days.includes(story.ymd);
  });
  return byDate || matches[0];
}

let updated = 0;
let skipped = 0;
for (const ann of bad) {
  const r = pickRowForAnn(ann);
  if (!r) {
    console.log('no CRM row for', ann.id, ann.author_name);
    skipped++;
    continue;
  }
  const credit = bookingAssignForRow(r, map, keys);
  if (!credit || isPresalesBookingCredit(credit, keys)) {
    console.log('still no sales credit', ann.id, {
      old: ann.author_name,
      submitter: r.submitted_by_name,
      credit,
      bookingId: r.id,
    });
    skipped++;
    continue;
  }
  const repName = formatPersonName(credit) || credit;
  const customer = r.customer_name ? formatPersonName(r.customer_name) : '';
  const home = customer ? `${customer}'s home` : 'a home';
  const quote = Number(r.quote_amount) || 0;
  const amount =
    quote >= 100000
      ? `₹${(quote / 100000).toFixed(quote % 100000 === 0 ? 0 : 2)}L`
      : `₹${Math.round(quote).toLocaleString('en-IN')}`;
  const big = quote >= 1_000_000;
  const title = big ? `Big one closed — ${repName}` : `New booking — ${repName}`;
  const content = big
    ? `${repName} closed ${home} for ${amount}.`
    : `${repName} booked ${home} for ${amount}.`;

  await pool.query(
    `UPDATE announcements
     SET author_name = ?, title = ?, content = ?, department = 'Sales'
     WHERE id = ?`,
    [repName, title, content, ann.id]
  );
  console.log({
    id: ann.id,
    from: ann.author_name,
    to: repName,
    customer: r.customer_name,
    bookingId: r.id,
    key: bookingPersonKey(repName),
  });
  updated++;
}

console.log({ updated, skipped });
await pool.end();
process.exit(0);
