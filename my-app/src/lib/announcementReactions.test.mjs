/**
 * Reaction hydrate + WhatsApp toggle semantics — run: npm run test:announcement-reactions
 */
import assert from 'node:assert/strict';

const REACTION_COUNT_KEYS = [
  'thumbsUp',
  'clap',
  'heart',
  'joy',
  'surprised',
  'pray',
  'fire',
  'party',
  'hundred',
  'rocket',
];

const DEFAULT_REACTIONS = {
  thumbsUp: 0,
  clap: 0,
  heart: 0,
  joy: 0,
  surprised: 0,
  pray: 0,
  fire: 0,
  party: 0,
  hundred: 0,
  rocket: 0,
  byUser: {},
  byUserAt: {},
  byUserRole: {},
};

function reconcile(byUser) {
  const counts = {};
  for (const type of Object.values(byUser)) {
    const t = String(type || '').trim();
    if (!t) continue;
    counts[t] = (counts[t] || 0) + 1;
  }
  return counts;
}

function parseReactions(raw) {
  let reactions = { ...DEFAULT_REACTIONS, ...(raw || {}) };
  const byUser =
    reactions.byUser && typeof reactions.byUser === 'object' ? { ...reactions.byUser } : {};
  reactions.byUser = byUser;
  if (Object.keys(byUser).length > 0) {
    const reconciled = reconcile(byUser);
    for (const k of REACTION_COUNT_KEYS) {
      reactions[k] = Math.max(Number(reactions[k]) || 0, reconciled[k] || 0);
    }
  }
  return reactions;
}

function applyWhatsAppReaction(raw, reactionType, userKey) {
  const reactions = parseReactions(raw);
  const byUser = { ...(reactions.byUser || {}) };
  const key = String(userKey || 'anonymous')
    .toLowerCase()
    .trim();
  const prev = byUser[key] || null;
  if (prev === reactionType) delete byUser[key];
  else byUser[key] = reactionType;
  reactions.byUser = byUser;
  const reconciled = reconcile(byUser);
  for (const k of REACTION_COUNT_KEYS) {
    const orphan = Number(reactions[k]) || 0;
    reactions[k] = Object.keys(byUser).length > 0 ? Math.max(orphan, reconciled[k] || 0) : orphan;
  }
  return reactions;
}

function reactionsForPersistence(reactions) {
  const parsed = parseReactions(reactions);
  const byUser = { ...(parsed.byUser || {}) };
  const fromMap = reconcile(byUser);
  const stored = { byUser };
  for (const k of REACTION_COUNT_KEYS) {
    stored[k] =
      Object.keys(byUser).length > 0
        ? Math.max(Number(parsed[k]) || 0, fromMap[k] || 0)
        : Number(parsed[k]) || 0;
  }
  return stored;
}

function createdAtIsoFromDbValue(raw) {
  if (raw == null) return new Date().toISOString();
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    const t = new Date(s.replace(' ', 'T') + '+05:30');
    if (!Number.isNaN(t.getTime())) return t.toISOString();
  }
  const t = new Date(s);
  if (!Number.isNaN(t.getTime())) return t.toISOString();
  return new Date().toISOString();
}

function hydrateReactionsFromRows(raw, rows) {
  const reactions = parseReactions(raw);
  const byUserAt = {};
  const byUserRole = {};
  if (rows.length > 0) {
    const byUser = { ...(reactions.byUser || {}) };
    for (const row of rows) {
      const key = String(row.viewer_key || '')
        .toLowerCase()
        .trim();
      if (!key) continue;
      byUser[key] = String(row.reaction_type || '').trim();
      if (row.created_at != null && row.created_at !== '') {
        byUserAt[key] = createdAtIsoFromDbValue(row.created_at);
      }
      if (row.author_role) byUserRole[key] = String(row.author_role);
    }
    reactions.byUser = byUser;
    const reconciled = reconcile(byUser);
    for (const k of REACTION_COUNT_KEYS) {
      reactions[k] = Math.max(Number(reactions[k]) || 0, reconciled[k] || 0);
    }
  }
  reactions.byUserAt = byUserAt;
  reactions.byUserRole = byUserRole;
  return reactions;
}

{
  let r = applyWhatsAppReaction({}, 'fire', 'priti@hubinterior.com');
  assert.equal(r.byUser['priti@hubinterior.com'], 'fire');
  assert.equal(r.fire, 1);
  r = applyWhatsAppReaction(r, 'fire', 'priti@hubinterior.com');
  assert.equal(r.byUser['priti@hubinterior.com'], undefined);
  r = applyWhatsAppReaction({}, 'clap', 'priti@hubinterior.com');
  r = applyWhatsAppReaction(r, 'fire', 'priti@hubinterior.com');
  assert.equal(r.byUser['priti@hubinterior.com'], 'fire');
  assert.equal(r.fire, 1);
  // Counts reconcile from byUser when map is non-empty (fire present).
  assert.ok(reconcile(r.byUser).fire === 1);
  assert.ok(!reconcile(r.byUser).clap);
}

{
  const raw = applyWhatsAppReaction({}, 'party', 'a@hub.com');
  raw.byUserAt = { 'a@hub.com': '2026-12-04T10:00:00.000Z' };
  raw.byUserRole = { 'a@hub.com': 'Sales Executive' };
  const stored = reactionsForPersistence(raw);
  assert.deepEqual(stored.byUser, { 'a@hub.com': 'party' });
  assert.equal(stored.party, 1);
  assert.equal(stored.byUserAt, undefined);
  assert.equal(stored.byUserRole, undefined);
}

{
  const hydrated = hydrateReactionsFromRows({ byUser: {}, clap: 0 }, [
    {
      viewer_key: 'priti@hubinterior.com',
      author_role: 'Sales Executive',
      reaction_type: 'fire',
      created_at: '2026-12-04 10:00:00',
    },
    {
      viewer_key: 'sachin@hubinterior.com',
      author_role: 'Presales Manager',
      reaction_type: 'fire',
      created_at: '2026-12-04 08:00:00',
    },
  ]);
  assert.equal(hydrated.byUser['priti@hubinterior.com'], 'fire');
  assert.equal(hydrated.byUserRole['priti@hubinterior.com'], 'Sales Executive');
  assert.ok(hydrated.byUserAt['priti@hubinterior.com']);
  assert.ok(hydrated.fire >= 2);
}

console.log('announcementReactions.test.mjs: ok');
