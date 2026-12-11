/**
 * List everyone with CRM hallway_dual_module and whether they fully qualify for dual access.
 * Usage: npx --yes tsx scripts/list-dual-access-users.mjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ensureCrmDualModuleSchema, getPool } = require('../src/lib/db.ts');
const { computeDualGranted } = require('../src/lib/hallwayDualModulePolicy.ts');
const { parseCrmUsersActive } = require('../src/lib/hallwayCrmLoginEligibility.ts');

await ensureCrmDualModuleSchema();

const pool = getPool();
const crmDb = process.env.CRM_DB_NAME || 'CRM';
const designDb = process.env.DESIGN_DB_NAME || 'DesignMod';

const [crmRows] = await pool.query(
  `
  SELECT id, email, username, full_name, role, CAST(active AS UNSIGNED) AS active,
         hallway_dual_module, hallway_dual_home_default
  FROM ${crmDb}.users
  WHERE hallway_dual_module <> 0
  ORDER BY LOWER(TRIM(email)), id
  `
);

const flagged = Array.isArray(crmRows) ? crmRows : [];
const byEmail = new Map();

for (const row of flagged) {
  const email = String(row.email || '').trim().toLowerCase();
  if (!email) continue;

  const [designRows] = await pool.query(
    `SELECT id, email, role FROM ${designDb}.users WHERE LOWER(TRIM(email)) = ? LIMIT 1`,
    [email]
  );
  const designUser = designRows[0]
    ? { id: designRows[0].id, email: designRows[0].email, role: designRows[0].role }
    : null;

  const fullyQualified = computeDualGranted({
    crmUser: row,
    designUser,
    canonicalEmail: email,
  });

  const entry = {
    email,
    name: String(row.full_name || row.username || '').trim() || null,
    crmUserId: row.id,
    crmUsername: row.username,
    crmRole: row.role,
    crmActive: parseCrmUsersActive(row.active),
    designRole: designUser?.role ?? null,
    hasDesignAccount: Boolean(designUser),
    homeDefault: row.hallway_dual_home_default,
    fullyQualified,
  };

  const prev = byEmail.get(email);
  if (!prev || (fullyQualified && !prev.fullyQualified)) {
    byEmail.set(email, entry);
  }
}

const users = [...byEmail.values()].sort((a, b) => a.email.localeCompare(b.email));
const qualified = users.filter((u) => u.fullyQualified);
const flaggedOnly = users.filter((u) => !u.fullyQualified);

console.log(
  JSON.stringify(
    {
      environment: { crmDb, designDb },
      summary: {
        crmRowsWithDualFlag: flagged.length,
        uniqueEmailsWithFlag: users.length,
        fullyQualifiedDualAccess: qualified.length,
        flagButNotFullyQualified: flaggedOnly.length,
      },
      fullyQualified: qualified,
      flagWithoutFullDual: flaggedOnly,
      uiFallbackNote:
        'SUPER_ADMIN and name/email containing ranjith or susmita also get CRM+Design in UI until DB flag is universal (permissions.ts).',
    },
    null,
    2
  )
);