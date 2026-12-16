import assert from 'node:assert/strict';
import { mergeAnnouncementReactionsJson } from './hallwayAnnouncementMerge.ts';

const merged = mergeAnnouncementReactionsJson(
  { byUser: { alice: 'clap', bob: 'fire' } },
  { byUser: { bob: 'heart' } }
);
assert.equal(merged.byUser.alice, 'clap');
assert.equal(merged.byUser.bob, 'heart');
assert.equal(merged.clap, 1);
assert.equal(merged.heart, 1);

console.log('hallwayAnnouncementMerge.test.mjs: ok');