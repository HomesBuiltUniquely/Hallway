/**
 * Booking assignee + meeting dedupe mirrors — run: npm run test:booking-attribution
 */
import assert from 'node:assert/strict';

function normalizeCrmLeadTable(leadType) {
  const raw = String(leadType || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  const aliases = {
    mlead: 'mlead',
    m: 'mlead',
    addlead: 'addlead',
    add: 'addlead',
  };
  return aliases[raw] || null;
}

function bookingPersonKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[_\s.\-]+/g, '');
}

function isPresalesBookingCredit(name, presalesKeys) {
  const key = bookingPersonKey(name);
  return Boolean(key) && presalesKeys.has(key);
}

function bookingAssignForRow(r, map, presalesKeys = new Set()) {
  const table = normalizeCrmLeadTable(r.lead_type);
  const id = Number(r.lead_id);
  const submitter = String(r.submitted_by_name || '').trim();
  if (table && id > 0) {
    const fromLead = map.get(`${table}:${id}`);
    if (fromLead && !isPresalesBookingCredit(fromLead, presalesKeys)) return fromLead;
  }
  if (submitter && !isPresalesBookingCredit(submitter, presalesKeys)) return submitter;
  if (presalesKeys.size && submitter && isPresalesBookingCredit(submitter, presalesKeys)) {
    return '';
  }
  return submitter;
}

const map = new Map([['mlead:78015', 'Meghana']]);
const row = {
  lead_id: 78015,
  lead_type: 'mlead',
  submitted_by_name: 'Mohammed Bilal',
};
assert.equal(bookingAssignForRow(row, map), 'Meghana', 'lead assignee wins over submitter');

assert.equal(
  bookingAssignForRow({ submitted_by_name: 'Mohammed Bilal' }, map),
  'Mohammed Bilal',
  'fallback submitter when no lead match'
);

const presales = new Set(['nithya', 'alice', 'umas']);
// Map omits PRESALES (as resolveBookingAssigneeMap does) — submitter wins
assert.equal(
  bookingAssignForRow(
    { lead_id: 2778, lead_type: 'glead', submitted_by_name: 'Mohammed Bilal' },
    new Map(),
    presales
  ),
  'Mohammed Bilal',
  'PRESALES assignee absent → sales submitter'
);

assert.equal(
  bookingAssignForRow(
    { lead_id: 1, lead_type: 'mlead', submitted_by_name: 'Alice' },
    new Map([['mlead:1', 'Alice']]),
    presales
  ),
  '',
  'drop when only PRESALES credit available'
);

function meetingActivityRank(row) {
  const prog = String(row.progress || '').toLowerCase();
  if (prog === 'in_progress') return 40;
  if (prog === 'scheduled') return 20;
  return 10;
}

function pickBest(group) {
  return [...group].sort((a, b) => meetingActivityRank(b) - meetingActivityRank(a))[0];
}

const group = [
  { id: 1, leadId: 9, progress: 'scheduled', meetingTime: '2:00 PM' },
  { id: 2, leadId: 9, progress: 'in_progress', meetingTime: '4:00 PM' },
  { id: 3, leadId: 9, progress: 'scheduled', meetingTime: '5:30 PM' },
];
assert.equal(pickBest(group).id, 2, 'in_progress wins for same lead');

console.log('bookingAttribution.test.mjs: ok');
