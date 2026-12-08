import assert from 'node:assert/strict';
import {
  buildCampaignObjectKey,
  publicUrlForS3Key,
  s3KeyFromCampaignImageUrl,
} from './s3CampaignImages.ts';

process.env.S3_BUCKET_NAME = 'hubinterior-quote-2026';
process.env.S3_CAMPAIGN_PREFIX = 'camping/';
process.env.AWS_REGION = 'ap-south-2';

const key = buildCampaignObjectKey('camp-test', 'jpg');
assert.ok(key.startsWith('camping/camp-test/'));
assert.ok(key.endsWith('.jpg'));
assert.ok(!key.includes('..'));

const url = publicUrlForS3Key(key);
assert.equal(s3KeyFromCampaignImageUrl(url), key);
assert.equal(s3KeyFromCampaignImageUrl('https://evil.com/camping/x.jpg'), null);
assert.equal(s3KeyFromCampaignImageUrl(''), null);

console.log('s3CampaignKey.test.mjs: ok');