import assert from 'node:assert/strict';
import {
  formatCampaignScheduleLine,
  isCampaignVisibleOnRail,
  matchesCampaignAudience,
  todayIstYmd,
} from './campaignSchedule.ts';

const base = { isActive: true, startsAt: '', endsAt: '' };

assert.equal(isCampaignVisibleOnRail({ ...base, isActive: false }), false);
assert.equal(isCampaignVisibleOnRail({ ...base, startsAt: '2099-01-01' }), false);
assert.equal(isCampaignVisibleOnRail({ ...base, endsAt: '2000-01-01' }), false);
assert.equal(isCampaignVisibleOnRail(base), true);

assert.equal(matchesCampaignAudience('All hubs', 'HBR'), true);
assert.equal(matchesCampaignAudience('HBR', 'HBR'), true);
assert.equal(matchesCampaignAudience('HBR', 'JP Nagar'), false);
assert.equal(matchesCampaignAudience('HBR', ''), true);

assert.ok(todayIstYmd().match(/^\d{4}-\d{2}-\d{2}$/));
assert.ok(formatCampaignScheduleLine('2026-12-31', 'HBR').includes('Until'));
assert.ok(formatCampaignScheduleLine('', 'All hubs').includes('No end date'));

console.log('campaignSchedule.test.mjs: ok');