/**
 * Re-resolve announcement_reactions.author_role from CRM + DesignMod (design users win).
 *
 * Run: node scripts/backfill-reaction-author-roles.mjs
 * Dry-run: DRY_RUN=1 node scripts/backfill-reaction-author-roles.mjs
 *
 * Updates rows where author_role is empty or generic (Team member, Hub, …).
 */
import mysql from 'mysql2/promise';

const DRY_RUN = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true';
/** Re-resolve every row (DesignMod wins over CRM). */
const REFRESH_ALL = process.env.REFRESH_ALL === '1' || process.env.REFRESH_ALL === 'true';

const DB = {
  host: process.env.DB_HOST || 'database-1.cl002gu0o5ft.ap-south-2.rds.amazonaws.com',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'admin',
  password: process.env.DB_PASSWORD || 'Hubinterior2019',
  database: process.env.DB_NAME || 'hallway_db',
  connectTimeout: 20000,
};

const CRM_DB = process.env.CRM_DB_NAME || 'CRM';
const DESIGN_DB = process.env.DESIGN_DB_NAME || 'DesignMod';

const GENERIC = new Set([
  '',
  'hub',
  'team',
  'member',
  'team member',
  'hub member',
  'user',
  'crm lead',
  'crm_lead',
]);

function formatJobRole(role) {
  const r = String(role || '').trim();
  if (!r || GENERIC.has(r.toLowerCase())) return '';
  if (/sales[_\s-]?manager/i.test(r) || r.toUpperCase() === 'SALES_MANAGER') return 'Sales Manager';
  if (/sales[_\s-]?executive/i.test(r) || r.toUpperCase() === 'SALES_EXECUTIVE') return 'Sales Executive';
  if (/presales[_\s-]?manager/i.test(r)) return 'Presales Manager';
  if (
    /territor(y|ial)[_\s-]?design[_\s-]?manager/i.test(r) ||
    r.toUpperCase() === 'TERRITORY_DESIGN_MANAGER' ||
    r.toUpperCase() === 'TERRITORIAL_DESIGN_MANAGER'
  ) {
    return 'Territory Design Manager';
  }
  if (/design[_\s-]?manager/i.test(r)) return 'Design Manager';
  if (/design[_\s-]?lead/i.test(r)) return 'Design Lead';
  if (/designer/i.test(r) && !/manager/i.test(r)) return 'Designer';
  return r
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function normRole(role) {
  return String(role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

function isGeneric(role) {
  const r = String(role || '').trim();
  if (!r) return true;
  if (GENERIC.has(r.toLowerCase())) return true;
  return !formatJobRole(r);
}

async function resolveRole(conn, { email, username, name }) {
  const local = email.includes('@') ? email.split('@')[0] : email || username;

  try {
    const [designUsers] = await conn.query(
      `
      SELECT role FROM ${DESIGN_DB}.users
      WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
         OR (? <> '' AND LOWER(TRIM(name)) = ?)
      LIMIT 1
      `,
      [email, email, name, name]
    );
    if (designUsers?.length) {
      const role = normRole(designUsers[0].role) || 'DESIGNER';
      return formatJobRole(role) || 'Designer';
    }
  } catch {
    /* optional */
  }

  const [crmUsers] = await conn.query(
    `
    SELECT role FROM ${CRM_DB}.users
    WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
       OR (? <> '' AND LOWER(TRIM(username)) = ?)
       OR (? <> '' AND LOWER(TRIM(username)) = ?)
       OR (? <> '' AND LOWER(TRIM(full_name)) = ?)
    LIMIT 5
    `,
    [email, email, username, username, local, local, name, name]
  );
  for (const u of crmUsers || []) {
    const role = normRole(u.role);
    if (role) return formatJobRole(role) || role.replace(/_/g, ' ');
  }
  if (email || name) {
    const [designers] = await conn.query(
      `
      SELECT id FROM ${CRM_DB}.designer
      WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
         OR (? <> '' AND LOWER(TRIM(name)) = ?)
      LIMIT 1
      `,
      [email, email, name, name]
    );
    if (designers?.length) return 'Designer';
  }
  return null;
}

async function main() {
  const conn = await mysql.createConnection(DB);
  try {
    const [rows] = await conn.query(
      `SELECT announcement_id, viewer_key, author_name, author_role FROM announcement_reactions`
    );
    let updated = 0;
    let skipped = 0;
    let unresolved = 0;
    for (const row of rows || []) {
      if (!REFRESH_ALL && !isGeneric(row.author_role)) {
        skipped += 1;
        continue;
      }
      const key = String(row.viewer_key || '')
        .trim()
        .toLowerCase();
      const email = key.includes('@') ? key : '';
      const username = !email && key ? key : '';
      const name = String(row.author_name || '')
        .trim()
        .toLowerCase();
      const role = await resolveRole(conn, { email, username, name });
      if (!role) {
        unresolved += 1;
        console.warn(
          `unresolved ${row.announcement_id} key=${row.viewer_key} name=${row.author_name}`
        );
        continue;
      }
      if (!REFRESH_ALL && String(row.author_role || '').trim() === role) {
        skipped += 1;
        continue;
      }
      console.log(
        `${DRY_RUN ? '[dry] ' : ''}${row.announcement_id} ${key}: ${row.author_role || '(empty)'} → ${role}`
      );
      if (!DRY_RUN) {
        await conn.query(
          `UPDATE announcement_reactions SET author_role = ? WHERE announcement_id = ? AND viewer_key = ?`,
          [role, row.announcement_id, row.viewer_key]
        );
      }
      updated += 1;
    }
    console.log(`done. updated=${updated} skipped_ok=${skipped} unresolved=${unresolved} dryRun=${DRY_RUN}`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});