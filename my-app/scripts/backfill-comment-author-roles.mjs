/**
 * Backfill hallway_db.comments.author_role from CRM.users / DesignMod.users.
 *
 * Run: node scripts/backfill-comment-author-roles.mjs
 * Dry-run: DRY_RUN=1 node scripts/backfill-comment-author-roles.mjs
 *
 * Only updates rows whose author_role is empty or generic (Hub, Team member, …).
 * Exact email / username / name match only — no fuzzy LIKE.
 */
import mysql from 'mysql2/promise';

const DRY_RUN = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true';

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

  // DesignMod first (design logins + profileImage source of truth).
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
    SELECT email, username, full_name, role
    FROM ${CRM_DB}.users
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
      `SELECT id, author_name, author_handle, author_role FROM comments`
    );
    let updated = 0;
    let skipped = 0;
    let unresolved = 0;
    for (const row of rows || []) {
      if (!isGeneric(row.author_role)) {
        skipped += 1;
        continue;
      }
      const handle = String(row.author_handle || '')
        .trim()
        .toLowerCase();
      const email = handle.includes('@') ? handle : '';
      const username = !email && handle ? handle : '';
      const name = String(row.author_name || '')
        .trim()
        .toLowerCase();
      const role = await resolveRole(conn, { email, username, name });
      if (!role) {
        unresolved += 1;
        console.warn(`unresolved comment ${row.id} name=${row.author_name} handle=${row.author_handle}`);
        continue;
      }
      console.log(`${DRY_RUN ? '[dry] ' : ''}update ${row.id}: ${row.author_role || '(empty)'} → ${role}`);
      if (!DRY_RUN) {
        await conn.query('UPDATE comments SET author_role = ? WHERE id = ?', [role, row.id]);
      }
      updated += 1;
    }
    console.log(
      `done. updated=${updated} skipped_ok=${skipped} unresolved=${unresolved} dryRun=${DRY_RUN}`
    );
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
