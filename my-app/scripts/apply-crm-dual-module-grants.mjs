/**
 * Apply CRM.users dual-module columns + known grants (Ranjith, Susmita, Dorothy).
 * Run: npm run apply-crm-dual-grants
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const { ensureCrmDualModuleSchema, getPool } = require('../src/lib/db.ts');

await ensureCrmDualModuleSchema();

const pool = getPool();
const crmDb = process.env.CRM_DB_NAME || 'CRM';
const [rows] = await pool.query(
  `
  SELECT id, email, username, role, hallway_dual_module, hallway_dual_home_default
  FROM ${crmDb}.users
  WHERE LOWER(TRIM(COALESCE(email, ''))) = 'dorothy@hubinterior.com'
    AND LOWER(TRIM(COALESCE(username, ''))) = 'dorothy'
  LIMIT 1
  `
);

if (!rows?.length) {
  console.error(
    'Dorothy row not found (email dorothy@hubinterior.com, username Dorothy). Fix CRM.users then re-run.'
  );
  process.exit(1);
}

console.log('CRM dual-module grants applied. Dorothy row:', rows[0]);
process.exit(0);