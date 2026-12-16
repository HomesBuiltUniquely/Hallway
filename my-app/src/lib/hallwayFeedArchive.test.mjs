/**
 * Persistent booking archive — run: npm run test:feed-archive
 */
import assert from 'node:assert/strict';

function parseAmountFromText(text) {
  if (!text) return { formatted: '₹0', valueInr: 0 };
  const lMatch = String(text).match(/(\d+(?:\.\d+)?)\s*L(?:akh)?/i);
  if (lMatch) return { formatted: `₹${lMatch[1]}L`, valueInr: Math.round(parseFloat(lMatch[1]) * 100000) };
  return { formatted: '₹0', valueInr: 0 };
}

function isPersistedBookingAnnouncement(post) {
  const id = String(post?.id || '');
  return id.startsWith('crm-booking-') && !id.startsWith('crm-booking-token-');
}

function bookingPostFromDbAnnouncement(row) {
  if (!isPersistedBookingAnnouncement(row)) return null;
  const haystack = `${row.title || ''} ${row.content || ''}`;
  const parsed = parseAmountFromText(haystack);
  if (!parsed.formatted || parsed.valueInr <= 0) return null;
  return { ...row, type: 'booking', quoteFormatted: parsed.formatted };
}

const LEGACY_NUMERIC = /^crm-booking-\d+$/;

function mergeArchivedBookingsIntoMap(postsMap, dbArchiveRows, opts) {
  const live = opts.liveBookingAnnouncementIds;
  for (const raw of dbArchiveRows) {
    const archived = bookingPostFromDbAnnouncement(raw);
    if (!archived?.id || postsMap.has(archived.id)) continue;
    if (LEGACY_NUMERIC.test(archived.id) && live && !live.has(archived.id)) continue;
    const dbPost = opts.announcementsMap.get(archived.id);
    postsMap.set(archived.id, {
      ...archived,
      createdAt: dbPost?.createdAt ?? archived.createdAt,
    });
  }
}

{
  assert.equal(isPersistedBookingAnnouncement({ id: 'crm-booking-abc' }), true);
  assert.equal(isPersistedBookingAnnouncement({ id: 'crm-booking-token-1' }), false);
}

{
  const post = bookingPostFromDbAnnouncement({
    id: 'crm-booking-1',
    title: 'Big one closed — Meghana',
    content: "closed for ₹14.62L.",
  });
  assert.equal(post.quoteFormatted, '₹14.62L');
}

{
  const dbRows = [
    {
      id: 'crm-booking-nov',
      title: 'Aman',
      content: '₹5.81L.',
      createdAt: '2026-11-05T06:58:00.000Z',
    },
  ];
  const map = new Map([
    [
      'crm-booking-dec',
      {
        id: 'crm-booking-dec',
        createdAt: '2026-12-01T08:00:00.000Z',
        quoteFormatted: '₹3.11L',
      },
    ],
  ]);
  const announcementsMap = new Map(dbRows.map((r) => [r.id, r]));
  mergeArchivedBookingsIntoMap(map, dbRows, { announcementsMap });
  assert.equal(map.size, 2);
  assert.equal(map.get('crm-booking-nov').createdAt, '2026-11-05T06:58:00.000Z');
}

{
  const map = new Map([
    [
      'crm-booking-lead-projects-1-2026-12-01',
      { id: 'crm-booking-lead-projects-1-2026-12-01', type: 'booking' },
    ],
  ]);
  const orphanLegacy = [
    {
      id: 'crm-booking-999',
      title: 'Big one closed — Priti',
      content: '₹20.97L.',
    },
  ];
  mergeArchivedBookingsIntoMap(map, orphanLegacy, {
    announcementsMap: new Map(),
    liveBookingAnnouncementIds: new Set(['crm-booking-lead-projects-1-2026-12-01']),
  });
  assert.equal(map.size, 1);
}

console.log('hallwayFeedArchive.test.mjs: ok');