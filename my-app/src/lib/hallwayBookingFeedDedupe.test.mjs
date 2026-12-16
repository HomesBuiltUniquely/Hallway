import assert from 'node:assert/strict';
import { bookingCanonicalAnnouncementId, bookingCanonicalKey } from './hallwayBookingAnnouncementKey.ts';
import { dedupeBookingDealsForFeed } from './hallwayBookingFeedDedupe.ts';

const base = {
  customerName: 'Srinivas',
  assign: 'Priti Dutta',
  dealValue: 2_097_000,
  listingType: 'booking',
  bookingStatus: 'confirmed',
  listingDate: '2025-12-04',
  bookingDoneDate: '2025-12-04',
  tenPercentPaidDate: null,
  tokenTakenDate: null,
  bookingDate: null,
  leadId: 9001,
  leadType: 'projects',
};

const key = bookingCanonicalKey({
  leadId: base.leadId,
  leadType: base.leadType,
  listingDateYmd: base.listingDate,
  assign: base.assign,
  customerName: base.customerName,
  dealValueInr: base.dealValue,
});
assert.ok(key.startsWith('lead:'));

const { winners, groups } = dedupeBookingDealsForFeed([
  { ...base, id: '10', createdAt: '2025-12-04T10:00:00.000Z' },
  { ...base, id: '22', createdAt: '2025-12-05T10:00:00.000Z' },
  { ...base, id: '33', createdAt: '2025-12-06T10:00:00.000Z' },
]);
assert.equal(winners.length, 1);
assert.equal(winners[0].id, '33');
assert.equal(groups.length, 1);
assert.equal(groups[0].legacyAnnouncementIds.length, 3);
assert.equal(groups[0].canonicalAnnouncementId, bookingCanonicalAnnouncementId(key));

console.log('hallwayBookingFeedDedupe.test.mjs: ok');