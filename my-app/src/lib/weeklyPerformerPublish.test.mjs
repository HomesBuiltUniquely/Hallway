/**
 * Weekly publish gate + server-coalesced honorBadges survive client register mapping.
 * Run: npm run test:weekly-performer-publish
 */
import assert from 'node:assert/strict';
import {
  shouldPublishWeeklyTopPerformerCard,
  resolveWeeklyPerformerContext,
  isPastWeeklyPublishGateIst,
} from './hallwayWeeklyPerformer.ts';
import { generateCrmAnnouncements } from './crmAnnouncementsGenerator.ts';

// Monday 7 Dec 2026 — before 10am IST
assert.equal(
  shouldPublishWeeklyTopPerformerCard(new Date('2026-12-07T09:30:00+05:30')),
  false
);
assert.equal(isPastWeeklyPublishGateIst(new Date('2026-12-07T09:30:00+05:30')), false);

// Monday 7 Dec 2026 — at/after 10am (scores week 30 Nov – 6 Dec)
{
  const atTen = new Date('2026-12-07T10:00:00+05:30');
  const noon = new Date('2026-12-07T12:00:00+05:30');
  assert.equal(shouldPublishWeeklyTopPerformerCard(atTen), true);
  assert.equal(shouldPublishWeeklyTopPerformerCard(noon), true);
  const ctx = resolveWeeklyPerformerContext(noon);
  assert.equal(ctx.scoringBounds.mondayYmd, '2026-11-30');
  assert.equal(ctx.scoringBounds.sundayYmd, '2026-12-06');
  assert.equal(ctx.cardId, 'crm-weekly-top-2026-11-30');
}

// Mon 30 Nov → scores 23–29 Nov (program anchor display week starts 23 Nov)
assert.equal(
  shouldPublishWeeklyTopPerformerCard(new Date('2026-11-30T12:00:00+05:30')),
  true
);

// Server merged weekly into booking: honorBadges must survive generateCrmAnnouncements (no re-coalesce)
{
  const posts = generateCrmAnnouncements({
    crmFeedItems: [
      {
        id: 'crm-booking-test-1',
        registerKind: 'booking',
        title: 'Big one closed — Meghana',
        content: 'Meghana closed a home for ₹14.62L.',
        quoteFormatted: '₹14.62L',
        timestamp: '2026-12-05',
        author: { name: 'Meghana', team: 'Sales Hub' },
        rawBooking: {
          bookingId: 'test-1',
          quoteAmount: 1462047,
          bookingDoneDate: '2026-12-05',
          listingType: 'booking',
        },
        honorBadges: ['Top of the week · Week of 30 Nov – 6 Dec'],
      },
    ],
  });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].honorBadges?.length, 1);
  assert.match(posts[0].honorBadges[0], /Top of the week/);
}

console.log('weeklyPerformerPublish.test.mjs: ok');