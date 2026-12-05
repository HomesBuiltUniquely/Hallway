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

function istWallToOffsetIso(wall) {
  const m = String(wall)
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!m) return null;
  return `${m[1]}T${m[2]}+05:30`;
}

function createdAtIsoFromDbValue(raw) {
  if (raw == null || raw === '') return istWallToOffsetIso('2026-12-04 00:00:00');
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/.test(s)) return s;
  const fromWall = istWallToOffsetIso(s);
  if (fromWall) return fromWall;
  return s;
}

function formatIstClockTime(dateInput) {
  if (!dateInput) return null;
  const s = String(dateInput).trim();
  const wall = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  let date;
  if (wall) {
    if (/\+05:30$/.test(s)) date = new Date(s);
    else if (!/[zZ]$/i.test(s) && !/[+-]\d{2}:\d{2}$/.test(s)) {
      date = new Date(`${wall[1]}T${wall[2]}+05:30`);
    } else if (/[zZ]$/i.test(s)) {
      date = new Date(`${wall[1]}T${wall[2]}+05:30`);
    } else date = new Date(s);
  } else date = new Date(s);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

{
  const iso = createdAtIsoFromDbValue('2026-12-04 16:58:03');
  assert.equal(iso, '2026-12-04T16:58:03+05:30');
  const clock = formatIstClockTime(iso);
  assert.match(clock.toLowerCase(), /4:58\s*pm/);
}

{
  // Legacy bad Zulu (IST wall stuffed as UTC) must still show 4:58 pm
  const clock = formatIstClockTime('2026-12-04T16:58:03.000Z');
  assert.match(clock.toLowerCase(), /4:58\s*pm/);
}

console.log('hallwayFeedSort.test.mjs: ok');