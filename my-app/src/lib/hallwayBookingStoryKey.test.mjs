import assert from 'node:assert/strict';
import {
  bookingCustomerCollapseKey,
  bookingStoryKeyFromAnnouncement,
  extractCustomerFromBookingContent,
} from './hallwayBookingStoryKey.ts';

const srinivasA = bookingStoryKeyFromAnnouncement(
  'Big one closed — Priti Dutta',
  "Priti Dutta (JP NAGAR) closed Srinivas's home for ₹20.97L.",
  'Priti Dutta'
);
const srinivasB = bookingStoryKeyFromAnnouncement(
  'Big one closed — Priti Dutta',
  "Priti Dutta (JP_NAGAR) closed Srinivas's home for ₹20.97L.",
  'Priti Dutta'
);
const srinivasC = bookingStoryKeyFromAnnouncement(
  'Big one closed — Priti Dutta',
  "Priti Dutta (JP Nagar Hub) closed Srinivas's home for ₹20.97L.",
  'Priti Dutta'
);

assert.equal(srinivasA, srinivasB);
assert.equal(srinivasB, srinivasC);
assert.equal(extractCustomerFromBookingContent("closed Srinivas's home for"), 'Srinivas');

const other = bookingStoryKeyFromAnnouncement(
  'Big one closed — Priti Dutta',
  "Priti Dutta (JP NAGAR) booked K. Santhi's home for ₹10.00L.",
  'Priti Dutta'
);
assert.notEqual(srinivasA, other);

const custA = bookingCustomerCollapseKey(
  'Big one closed — Priti Dutta',
  "Priti Dutta (JP NAGAR) closed Srinivas's home for ₹20.97L.",
  'Priti Dutta'
);
const custB = bookingCustomerCollapseKey(
  'Big one closed — Priti Dutta',
  "Priti Dutta (JP_NAGAR) closed Srinivas's home for ₹20.63L.",
  'Priti Dutta'
);
assert.equal(custA, custB);
assert.equal(custA, 'cust:priti dutta|srinivas');

console.log('hallwayBookingStoryKey.test.mjs: ok');