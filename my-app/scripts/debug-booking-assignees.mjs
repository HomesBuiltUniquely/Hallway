import { getPool } from '../src/lib/db.ts';
import {
  loadBookingDealsForPeriod,
  resolveBookingAssigneeMap,
  bookingAssignForRow,
} from '../src/lib/hallwayBookingFeedFromCrm.ts';

const pool = getPool();
const crmDb = 'CRM';

const [rows] = await pool.query(
  `SELECT id, lead_id, lead_type, customer_name, submitted_by_name, quote_amount, listing_type
   FROM ${crmDb}.booking_token_record
   WHERE LOWER(TRIM(listing_type)) = 'booking'
     AND LOWER(TRIM(COALESCE(booking_status,''))) NOT IN ('cancelled','canceled')
   ORDER BY created_at DESC
   LIMIT 40`
);

const { map, presalesKeys } = await resolveBookingAssigneeMap(rows, crmDb);
console.log('--- credit resolution (lead.assignee vs submitter; PRESALES skipped) ---');
for (const r of rows) {
  const credited = bookingAssignForRow(r, map, presalesKeys);
  const table = String(r.lead_type || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  const leadKey = `${table}:${Number(r.lead_id)}`;
  const leadAssignee = map.get(leadKey) || null;
  console.log({
    customer: r.customer_name,
    submitter: r.submitted_by_name,
    leadAssignee,
    credited,
    lead: leadKey,
  });
}

const names = [
  ...new Set(
    rows.flatMap((r) => [
      String(r.submitted_by_name || ''),
      bookingAssignForRow(r, map, presalesKeys),
      map.get(
        `${String(r.lead_type || '')
          .trim()
          .toLowerCase()
          .replace(/[\s_-]+/g, '')}:${Number(r.lead_id)}`
      ) || '',
    ])
  ),
].filter(Boolean);

const [users] = await pool.query(
  `SELECT id, full_name, username, role, branch, sales_executive_id, pre_sales_id
   FROM ${crmDb}.users
   WHERE full_name IN (${names.map(() => '?').join(',')})
      OR username IN (${names.map(() => '?').join(',')})`,
  [...names, ...names]
);
console.log('--- CRM users for credited names ---');
for (const u of users) {
  console.log({
    id: u.id,
    full_name: u.full_name,
    username: u.username,
    role: u.role,
    branch: u.branch,
    sales_executive_id: u.sales_executive_id,
    pre_sales_id: u.pre_sales_id,
  });
}

const [presales] = await pool.query(
  `SELECT id, full_name, username, role, branch
   FROM ${crmDb}.users
   WHERE UPPER(REPLACE(COALESCE(role,''),' ','_')) LIKE '%PRESALES%'
   ORDER BY full_name`
);
console.log('--- all PRESALES role users ---');
for (const u of presales) console.log(u.full_name, u.role, u.username);

const [anns] = await pool.query(
  `SELECT author_name, COUNT(*) c FROM announcements
   WHERE id LIKE 'crm-booking-%' AND id NOT LIKE 'crm-booking-token-%'
   GROUP BY author_name ORDER BY c DESC`
);
console.log('--- announcement authors ---');
for (const a of anns) console.log(a.c, a.author_name);

process.exit(0);