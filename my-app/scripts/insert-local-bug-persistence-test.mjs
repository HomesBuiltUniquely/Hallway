/**
 * Insert one test bug into the database configured in my-app/.env.local (local only).
 * Refuses non-local DB_HOST.
 */
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadEnv(filePath) {
  const cfg = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    cfg[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return cfg;
}

const cfg = loadEnv(path.resolve(__dirname, '../.env.local'));
const host = cfg.DB_HOST || '';
const h = host.toLowerCase();
if (!['127.0.0.1', 'localhost', '::1'].includes(h)) {
  console.error('REFUSED: .env.local DB_HOST is not local.');
  process.exit(2);
}

const testId = 'BUG-LOCAL-PERSIST-TEST';

const conn = await mysql.createConnection({
  host: cfg.DB_HOST,
  port: parseInt(cfg.DB_PORT || '3306', 10),
  user: cfg.DB_USER,
  password: cfg.DB_PASSWORD,
  database: cfg.DB_NAME || 'hallway_db',
});

const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
await conn.query(`DELETE FROM support_bug_reports WHERE id = ?`, [testId]);
await conn.query(
  `INSERT INTO support_bug_reports (
    id, issue_title, issue_type, module, reporter_id, reporter_name,
    suggested_severity, severity, status, description, expected_behaviour, steps_to_reproduce,
    evidence, public_comments, internal_notes, activity, reported_at, last_updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [
    testId,
    'LOCAL PERSISTENCE TEST — safe to delete',
    'other',
    'Hallway',
    'persist-test@local.dev',
    'Persist Test',
    'low',
    'medium',
    'Reported',
    'Created by scripts/insert-local-bug-persistence-test.mjs',
    'Row visible in Workbench',
    '1. Run script\n2. Query MySQL',
    '[]',
    '[]',
    '[]',
    '[]',
    stamp,
    stamp,
  ]
);
const [rows] = await conn.query('SELECT id, issue_title FROM support_bug_reports WHERE id = ?', [
  testId,
]);
await conn.end();
console.log(`host=${cfg.DB_HOST} database=${cfg.DB_NAME}`);
console.log(`inserted: ${rows[0]?.id} — ${rows[0]?.issue_title}`);