/**
 * Verify dual-module grant for a login identifier (same row selection as Hallway login).
 * Usage: npx --yes tsx scripts/check-dual-grant.mjs [email-or-username]
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ensureCrmDualModuleSchema, getPool } = require('../src/lib/db.ts');
const { computeDualGranted, defaultHomeFeedFromCrmColumn } = require('../src/lib/hallwayDualModulePolicy.ts');
const {
  parseCrmUsersActive,
  loginKeysFromIdentifier,
  pickCrmLoginUserRow,
} = require('../src/lib/hallwayCrmLoginEligibility.ts');

const identifier = String(process.argv[2] || 'dorothy@hubinterior.com').trim();
const keys = loginKeysFromIdentifier(identifier);

await ensureCrmDualModuleSchema();

const pool = getPool();
const designDb = process.env.DESIGN_DB_NAME || 'DesignMod';
const crmDb = process.env.CRM_DB_NAME || 'CRM';

const [crmRows] = await pool.query(
  `
  SELECT id, email, username, full_name, role, CAST(active AS UNSIGNED) AS active,
         hallway_dual_module, hallway_dual_home_default
  FROM ${crmDb}.users
  WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
     OR (? <> '' AND LOWER(TRIM(username)) = ?)
     OR (? <> '' AND LOWER(TRIM(username)) = ?)
     OR (? <> '' AND LOWER(TRIM(full_name)) = ?)
  ORDER BY hallway_dual_module DESC, active DESC
  LIMIT 5
  `,
  [
    keys.email,
    keys.email,
    keys.username,
    keys.username,
    keys.local,
    keys.local,
    keys.name,
    keys.name,
  ]
);

const crmUser = pickCrmLoginUserRow(Array.isArray(crmRows) ? crmRows : [], identifier);
const canonicalEmail = String(crmUser?.email || keys.email || '')
  .trim()
  .toLowerCase();

const [designRows] = await pool.query(
  `SELECT id, email, role FROM ${designDb}.users WHERE LOWER(TRIM(email)) = ? LIMIT 1`,
  [canonicalEmail]
);

const designUser = designRows[0]
  ? { id: designRows[0].id, email: designRows[0].email, role: designRows[0].role }
  : null;

const dualGranted = computeDualGranted({
  crmUser,
  designUser,
  canonicalEmail,
});

const out = {
  identifier,
  matchedCrmRows: Array.isArray(crmRows) ? crmRows.length : 0,
  pickedCrmUser: crmUser,
  designUser,
  crmActive: crmUser ? parseCrmUsersActive(crmUser.active) : null,
  dualGranted,
  defaultHomeFeed: dualGranted ? defaultHomeFeedFromCrmColumn(crmUser?.hallway_dual_home_default) : null,
};

console.log(JSON.stringify(out, null, 2));
process.exit(dualGranted ? 0 : 1);