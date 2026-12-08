/**
 * One-off: upload a local image to S3 and insert active_campaign row.
 * Usage (from my-app):
 *   npx tsx scripts/publish-campaign-image.mjs --image "path/to.jpg" --title "..." [--subtitle "..."] [--ends 2026-12-31]
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnvLocal() {
  const p = resolve(process.cwd(), '.env.local');
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : '';
}

loadEnvLocal();

const imagePath = resolve(arg('image') || '');
const title = arg('title') || 'Book your home interior';
const subtitle = arg('subtitle') || 'Get Furniture worth ₹ 2 Lakh — 100% FREE';
const ends = arg('ends') || '2026-12-31';

if (!imagePath || !existsSync(imagePath)) {
  console.error('Missing or invalid --image path');
  process.exit(1);
}

const { isS3CampaignConfigured, uploadCampaignImage } = await import(
  '../src/lib/s3CampaignImages.ts'
);
const { createCampaign } = await import('../src/lib/db.ts');

if (!isS3CampaignConfigured()) {
  console.error(
    'S3 not configured. Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY in .env.local (non-empty), then retry.'
  );
  process.exit(1);
}

const buffer = readFileSync(imagePath);
const draftId = `camp-seed-${Date.now()}`;
const { imageUrl } = await uploadCampaignImage(
  buffer,
  draftId,
  imagePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
);

const campaign = await createCampaign({
  title,
  subtitle,
  imageUrl,
  buttonLink: '',
  startsAt: '',
  endsAt: ends,
  audience: 'All hubs',
  isActive: true,
});

console.log('Published campaign:', campaign.id);
console.log('Image URL:', imageUrl);
process.exit(0);