/**
 * Merge when multiple live CRM rows share a canonical key (same month).
 * Usage: npx --yes tsx scripts/merge-duplicate-booking-announcements.mjs [--dry-run]
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dryRun = process.argv.includes('--dry-run');

const { getPool } = require('../src/lib/db.ts');
const { loadThisMonthBookingDeals } = require('../src/lib/hallwayBookingFeedFromCrm.ts');
const { dedupeBookingDealsForFeed } = require('../src/lib/hallwayBookingFeedDedupe.ts');
const { mergeBookingAnnouncementAliases } = require('../src/lib/db.ts');

const deals = await loadThisMonthBookingDeals();
const { groups } = dedupeBookingDealsForFeed(deals);
const toMerge = groups.filter((g) => g.legacyAnnouncementIds.length > 1);

console.log(
  JSON.stringify(
    {
      dryRun,
      monthDeals: deals.length,
      dedupeGroups: groups.length,
      groupsNeedingMerge: toMerge.length,
      preview: toMerge.map((g) => ({
        canonical: g.canonicalAnnouncementId,
        winnerBookingId: g.winner.id,
        legacy: g.legacyAnnouncementIds,
      })),
    },
    null,
    2
  )
);

if (dryRun || toMerge.length === 0) process.exit(0);

const pool = getPool();
for (const g of toMerge) {
  const w = g.winner;
  const big = Number(w.dealValue) >= 1_000_000;
  const rep = String(w.assign || 'Sales');
  const customer = String(w.customerName || '').trim();
  const home = customer ? `${customer}'s home` : 'a home';
  const amount = `₹${(Number(w.dealValue) / 100_000).toFixed(2)}L`;
  const title = big ? `Big one closed — ${rep}` : `New booking — ${rep}`;
  const content = big ? `${rep} closed ${home} for ${amount}.` : `${rep} booked ${home} for ${amount}.`;
  await mergeBookingAnnouncementAliases(pool, g.canonicalAnnouncementId, g.legacyAnnouncementIds, {
    title,
    content,
    timestampText: w.listingDate,
    author: { name: rep },
    department: 'Sales',
  });
  console.log('merged', g.canonicalAnnouncementId);
}