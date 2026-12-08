import assert from 'node:assert/strict';
import {
  HOME_MAIN_RAIL_MAX_H,
  shouldShowCampaignOverlayText,
} from './hallwayHomeLayout.ts';

assert.equal(HOME_MAIN_RAIL_MAX_H, '40rem');
assert.equal(shouldShowCampaignOverlayText({ imageUrl: '', imgFailed: false }), true);
assert.equal(shouldShowCampaignOverlayText({ imageUrl: 'https://x/y.jpg', imgFailed: false }), false);
assert.equal(shouldShowCampaignOverlayText({ imageUrl: 'https://x/y.jpg', imgFailed: true }), true);
assert.equal(shouldShowCampaignOverlayText({ imageUrl: '', forceOverlay: true }), true);

console.log('hallwayHomeLayout.test.mjs: ok');