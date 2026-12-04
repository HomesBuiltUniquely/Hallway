/**
 * Migrate announcements.reactions JSON byUser into announcement_reactions rows.
 *
 * Run: node scripts/backfill-announcement-reactions.mjs
 * Dry-run: DRY_RUN=1 node scripts/backfill-announcement-reactions.mjs
 *
 * Legacy reactions have no historical timestamp — created_at is left NULL
 * (UI hides relative time). New reactions after deploy get accurate created_at on toggle.
 *
 * Also resolves author_role from CRM.users / DesignMod.users when possible.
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

function formatJobRole(role) {
  const r = String(role || '').trim();
  if (!r) return '';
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

async function resolveRole(conn, key) {
  const email = key.includes('@') ? key : '';
  const username = !email ? key : '';
  const local = email.includes('@') ? email.split('@')[0] : email || username;
  const [crmUsers] = await conn.query(
    `
    SELECT role FROM ${CRM_DB}.users
    WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
       OR (? <> '' AND LOWER(TRIM(username)) = ?)
       OR (? <> '' AND LOWER(TRIM(username)) = ?)
    LIMIT 3
    `,
    [email, email, username, username, local, local]
  );
  if (crmUsers?.[0]?.role) {
    const role = normRole(crmUsers[0].role);
    return formatJobRole(role) || role.replace(/_/g, ' ') || 'Team member';
  }
  if (email) {
    const [designers] = await conn.query(
      `SELECT id FROM ${CRM_DB}.designer WHERE LOWER(TRIM(email)) = ? LIMIT 1`,
      [email]
    );
    if (designers?.length) return 'Designer';
  }
  try {
    const [designUsers] = await conn.query(
      `SELECT role FROM ${DESIGN_DB}.users WHERE LOWER(TRIM(email)) = ? LIMIT 1`,
      [email || key]
    );
    if (designUsers?.[0]) {
      const role = normRole(designUsers[0].role) || 'DESIGNER';
      return formatJobRole(role) || 'Designer';
    }
  } catch {
    /* optional */
  }
  return 'Team member';
}

function parseByUser(raw) {
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const byUser = parsed?.byUser;
    return byUser && typeof byUser === 'object' ? byUser : {};
  } catch {
    return {};
  }
}

async function main() {
  const conn = await mysql.createConnection(DB);
  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS announcement_reactions (
        announcement_id VARCHAR(191) NOT NULL,
        viewer_key VARCHAR(255) NOT NULL,
        author_name VARCHAR(255) NULL,
        author_role VARCHAR(255) NULL,
        reaction_type VARCHAR(32) NOT NULL,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        PRIMARY KEY (announcement_id, viewer_key),
        INDEX idx_reactions_announcement (announcement_id),
        INDEX idx_reactions_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [rows] = await conn.query(`SELECT id, reactions FROM announcements`);
    let inserted = 0;
    let skipped = 0;
    for (const row of rows || []) {
      const byUser = parseByUser(row.reactions);
      for (const [viewerKeyRaw, reactionTypeRaw] of Object.entries(byUser)) {
        const viewerKey = String(viewerKeyRaw || '')
          .toLowerCase()
          .trim();
        const reactionType = String(reactionTypeRaw || '').trim();
        if (!viewerKey || !reactionType) continue;

        const [existing] = await conn.query(
          `SELECT viewer_key FROM announcement_reactions WHERE announcement_id = ? AND viewer_key = ? LIMIT 1`,
          [row.id, viewerKey]
        );
        if (existing?.length) {
          skipped += 1;
          continue;
        }

        const authorRole = await resolveRole(conn, viewerKey);
        const now = new Date();
        console.log(
          `${DRY_RUN ? '[dry] ' : ''}insert ${row.id} ${viewerKey} ${reactionType} role=${authorRole}`
        );
        if (!DRY_RUN) {
          await conn.query(
            `INSERT INTO announcement_reactions (
              announcement_id, viewer_key, author_name, author_role, reaction_type, created_at, updated_at
            ) VALUES (?, ?, NULL, ?, ?, NULL, ?)`,
            [row.id, viewerKey, authorRole, reactionType, now]
          );
        }
        inserted += 1;
      }
    }
    console.log(`done. inserted=${inserted} already_present=${skipped} dryRun=${DRY_RUN}`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
