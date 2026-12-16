import assert from 'node:assert/strict';
import {
  applyFrozenRecognitionToDeals,
  freezeRecognitionYmd,
  minYmd,
} from './hallwayBookingRecognitionFreeze.ts';

assert.equal(minYmd('2026-12-16', '2026-12-13'), '2026-12-13');
assert.equal(freezeRecognitionYmd('2026-12-13', '2026-12-16'), '2026-12-13');
assert.equal(freezeRecognitionYmd(null, '2026-12-16'), '2026-12-16');

const deals = [
  {
    id: '1',
    leadId: 1582,
    leadType: 'mlead',
    customerName: 'fahima',
    assign: 'Somashekar V',
    dealValue: 600000,
    listingType: 'booking',
    bookingStatus: 'confirmed',
    listingDate: '2026-12-16',
    bookingDoneDate: '2026-12-16',
    tenPercentPaidDate: '2026-12-16',
    tokenTakenDate: null,
    bookingDate: '2026-12-16',
    createdAt: null,
  },
];
const freeze = new Map([['lead:mlead:1582', '2026-12-13']]);
const out = applyFrozenRecognitionToDeals(deals, freeze);
assert.equal(out[0].listingDate, '2026-12-13');
assert.equal(out[0].bookingDoneDate, '2026-12-13');

console.log('hallwayBookingRecognitionFreeze.test.mjs: ok');