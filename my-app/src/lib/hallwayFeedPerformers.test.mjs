/**
 * Top Performers tab eligibility — run: npm run test:feed-performers
 */
import assert from 'node:assert/strict';
import {
  hasTopPerformerHonorBadge,
  isTopPerformerFeedPost,
  performerHonorRailLabel,
} from './hallwayFeedPerformers.ts';

assert.equal(hasTopPerformerHonorBadge({ honorBadges: ['Top of the week · Week of 30 Nov – 6 Dec'] }), true);
assert.equal(hasTopPerformerHonorBadge({ honorBadges: ['Leading December'] }), true);
assert.equal(hasTopPerformerHonorBadge({ honorBadges: ['Great job'] }), false);
assert.equal(hasTopPerformerHonorBadge({}), false);

assert.equal(isTopPerformerFeedPost({ type: 'performer', id: 'crm-weekly-top-2026-11-30' }), true);
assert.equal(
  isTopPerformerFeedPost({
    type: 'booking',
    id: 'crm-booking-1',
    honorBadges: ['Top of the week · Week of 30 Nov – 6 Dec'],
  }),
  true
);
assert.equal(isTopPerformerFeedPost({ type: 'booking', id: 'crm-booking-1' }), false);

assert.equal(
  performerHonorRailLabel(['Top of the week · Week of 30 Nov – 6 Dec']),
  'Top Performers — Weekly'
);
assert.equal(performerHonorRailLabel(['Leading November']), 'Top Performers — This month');

console.log('hallwayFeedPerformers.test.mjs: ok');