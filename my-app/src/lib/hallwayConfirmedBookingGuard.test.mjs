import assert from 'node:assert/strict';
import {
  announcementLooksLikeTokenOnly,
  bookingAmountsCompat,
  isConfirmedBookingFeedAnnouncement,
  matchKeysForBookingAnnouncement,
} from './hallwayConfirmedBookingGuard.ts';

assert.equal(bookingAmountsCompat(1_545_905, 1_546_000), true);
assert.equal(bookingAmountsCompat(610_453, 610_000), true);
assert.equal(bookingAmountsCompat(600_000, 900_000), false);

const confirmed = new Set(['cust:danush rao|poornima deepak', 'lead:websitelead:485']);
const tokens = [
  { assign: 'danush rao', customer: 'naveen', amount: 1_545_905 },
  { assign: 'jayashree', customer: 'sankalp', amount: 610_453 },
];

assert.equal(
  announcementLooksLikeTokenOnly(
    {
      title: 'Big one closed — Danush Rao',
      content: "Danush Rao (HBR) closed Naveen's home for ₹15.46L.",
      author_name: 'Danush Rao',
    },
    tokens,
    confirmed
  ),
  true
);

assert.equal(
  announcementLooksLikeTokenOnly(
    {
      title: 'Big one closed — Danush Rao',
      content: "Danush Rao (HBR) closed Poornima Deepak's home for ₹10.54L.",
      author_name: 'Danush Rao',
    },
    tokens,
    confirmed
  ),
  false
);

assert.equal(
  isConfirmedBookingFeedAnnouncement(
    {
      id: 'crm-booking-story-be9629cace15c76c94d4',
      title: 'New booking — Jayashree',
      content: "Jayashree (SARJAPUR) booked Sankalp's home for ₹6.10L.",
      author_name: 'Jayashree',
    },
    confirmed
  ),
  false
);

assert.equal(
  isConfirmedBookingFeedAnnouncement(
    {
      id: 'crm-booking-lead-websitelead-485-2026-12-02',
      title: 'Big one closed — Danush Rao',
      content: "Danush Rao (HBR) closed Chandra Sharma's home for ₹66.18L.",
      author_name: 'Danush Rao',
    },
    confirmed
  ),
  true
);

const keys = matchKeysForBookingAnnouncement({
  id: 'crm-booking-lead-websitelead-485-2026-12-02',
  title: 'Big one closed — Danush Rao',
  content: "closed Chandra Sharma's home",
  authorName: 'Danush Rao',
});
assert.ok(keys.includes('lead:websitelead:485'));

console.log('hallwayConfirmedBookingGuard.test.mjs: ok');