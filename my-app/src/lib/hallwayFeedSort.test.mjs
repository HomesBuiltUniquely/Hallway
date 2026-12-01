/**
 * Feed sort — run: node src/lib/hallwayFeedSort.test.mjs
 */
import assert from 'node:assert/strict';

function hallwayCreatedAtMs(post) {
  const raw = post?.createdAt;
  if (raw) {
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
      const t = new Date(s.replace(' ', 'T') + '+05:30').getTime();
      if (Number.isFinite(t)) return t;
    }
    const t = new Date(s).getTime();
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

function compareFeedPostsNewestFirst(a, b) {
  return hallwayCreatedAtMs(b) - hallwayCreatedAtMs(a);
}

{
  const dec = { id: 'crm-booking-dec', createdAt: '2026-12-01T08:00:00.000Z' };
  const nov = { id: 'crm-booking-nov', createdAt: '2026-11-28T10:00:00.000Z' };
  assert.ok(compareFeedPostsNewestFirst(dec, nov) < 0);
}

{
  const a = { createdAt: '2026-11-05 06:58:06' };
  const b = { createdAt: '2026-11-28 14:00:00' };
  assert.ok(hallwayCreatedAtMs(b) > hallwayCreatedAtMs(a));
}

{
  const synthetic = '2026-12-01T10:00:00+05:30';
  const earlyDb = '2026-11-12T09:31:00.000Z';
  const isBoard = (id) =>
    id.startsWith('crm-monthly-top-') ||
    id.startsWith('crm-weekly-top-') ||
    id.startsWith('crm-month-milestone-');
  function merge(id, s, db) {
    if (isBoard(id) && s) {
      const c = new Date(s).getTime();
      const d = db ? new Date(db).getTime() : 0;
      if (c >= d) return s;
    }
    return db ?? s;
  }
  assert.equal(
    merge('crm-monthly-top-2026-11', synthetic, earlyDb),
    synthetic
  );
}

console.log('hallwayFeedSort.test.mjs: ok');