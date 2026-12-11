/**
 * CRM login inactive gate — run: npm run test:crm-login-eligibility
 */
import assert from 'node:assert/strict';

function parseCrmUsersActive(raw) {
  if (raw === null || raw === undefined) return true;
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
    return raw.length > 0 && raw[0] !== 0;
  }
  if (raw instanceof Uint8Array) {
    return raw.length > 0 && raw[0] !== 0;
  }
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  const s = String(raw).trim().toLowerCase();
  if (s === '0' || s === 'false' || s === 'no' || s === 'inactive') return false;
  return true;
}

function resolveInactiveFromMatches(rows) {
  if (!rows.length) return { blocked: false };
  if (rows.length === 1) {
    const row = rows[0];
    if (!parseCrmUsersActive(row.active)) {
      return { blocked: true, userId: Number(row.id) || undefined };
    }
    return { blocked: false };
  }
  const allInactive = rows.every((r) => !parseCrmUsersActive(r.active));
  if (allInactive) {
    return { blocked: true, userId: Number(rows[0].id) || undefined };
  }
  return { blocked: false };
}

function loginKeysFromIdentifier(identifier) {
  const trimmed = String(identifier || '').trim();
  const lower = trimmed.toLowerCase();
  const email = lower.includes('@') ? lower : '';
  const username = email ? email.split('@')[0] : lower;
  const local = email ? email.split('@')[0] : lower;
  const name = email ? '' : lower;
  return { email, username, local, name };
}

assert.equal(parseCrmUsersActive(1), true);
assert.equal(parseCrmUsersActive(0), false);
assert.equal(parseCrmUsersActive(true), true);
assert.equal(parseCrmUsersActive(false), false);
assert.equal(parseCrmUsersActive(null), true);
assert.equal(parseCrmUsersActive(undefined), true);
assert.equal(parseCrmUsersActive('0'), false);
assert.equal(parseCrmUsersActive('false'), false);
assert.equal(parseCrmUsersActive('1'), true);
assert.equal(parseCrmUsersActive(Buffer.from([0])), false);
assert.equal(parseCrmUsersActive(Buffer.from([1])), true);

assert.deepEqual(resolveInactiveFromMatches([]), { blocked: false });
assert.deepEqual(resolveInactiveFromMatches([{ id: 9, active: 0 }]), { blocked: true, userId: 9 });
assert.deepEqual(resolveInactiveFromMatches([{ id: 9, active: 1 }]), { blocked: false });
assert.deepEqual(resolveInactiveFromMatches([{ id: 1, active: 0 }, { id: 2, active: 0 }]), {
  blocked: true,
  userId: 1,
});
assert.deepEqual(resolveInactiveFromMatches([{ id: 1, active: 0 }, { id: 2, active: 1 }]), {
  blocked: false,
});

const durgaKeys = loginKeysFromIdentifier('Durga Prajapat');
assert.equal(durgaKeys.email, '');
assert.equal(durgaKeys.name, 'durga prajapat');
assert.equal(durgaKeys.username, 'durga prajapat');

const emailKeys = loginKeysFromIdentifier('User@HubInterior.com');
assert.equal(emailKeys.email, 'user@hubinterior.com');
assert.equal(emailKeys.local, 'user');
assert.equal(emailKeys.name, '');

/** Mirrors pickCrmLoginUserRow scoring — regression for duplicate CRM rows (e.g. Dorothy). */
function pickCrmLoginUserRowTest(rows, identifier) {
  if (!rows.length) return null;
  if (rows.length === 1) return rows[0];
  const lower = String(identifier || '').trim().toLowerCase();
  const email = lower.includes('@') ? lower : '';
  const username = email ? lower.split('@')[0] : lower;
  const score = (row) => {
    let s = 0;
    if (parseCrmUsersActive(row.active)) s += 100;
    const dual = row.hallway_dual_module;
    const dualOn =
      dual === 1 ||
      dual === true ||
      (typeof dual === 'string' && ['1', 'true', 'yes'].includes(dual.toLowerCase()));
    if (dualOn) s += 50;
    const rowEmail = String(row.email || '').trim().toLowerCase();
    if (email && rowEmail === email) s += 30;
    const rowUser = String(row.username || '').trim().toLowerCase();
    if (username && rowUser === username) s += 15;
    return s;
  };
  return [...rows].sort((a, b) => score(b) - score(a))[0];
}

const dorothyPicked = pickCrmLoginUserRowTest(
  [
    { id: 1, email: 'dorothy@hubinterior.com', username: 'dorothy', role: 'DESIGNER', active: 1, hallway_dual_module: 0 },
    { id: 43, email: 'dorothy@hubinterior.com', username: 'Dorothy', role: 'ADMIN', active: 1, hallway_dual_module: 1 },
  ],
  'dorothy@hubinterior.com'
);
assert.equal(dorothyPicked?.id, 43);

console.log('hallwayCrmLoginEligibility.test.mjs: ok');