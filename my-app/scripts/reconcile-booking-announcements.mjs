/**
 * Merge orphan DB booking announcements (legacy crm-booking-{id}) by canonical key.
 * Usage: npx --yes tsx scripts/reconcile-booking-announcements.mjs [--dry-run]
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dryRun = process.argv.includes('--dry-run');

const { getPool } = require('../src/lib/db.ts');
const { runOrphanBookingAnnouncementReconcile } = require('../src/lib/reconcileOrphanBookingAnnouncements.ts');

const pool = getPool();
const result = await runOrphanBookingAnnouncementReconcile(pool, { dryRun, limit: 100 });

console.log(JSON.stringify({ dryRun, merged: result.merged, groups: result.previews }, null, 2));
process.exit(0);