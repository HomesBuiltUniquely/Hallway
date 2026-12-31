/**
 * Bootstrap support_bug_reports on LOCAL MySQL only.
 *
 *   node scripts/bootstrap-support-bug-reports-local.mjs
 *   node scripts/bootstrap-support-bug-reports-local.mjs --env-file ../../server/.env
 *
 * Refuses remote/RDS hosts. Safe to rerun (CREATE IF NOT EXISTS + idempotent alters).
 */
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const REMOTE_HOST_PATTERNS = [
  /amazonaws\.com/i,
  /rds\./i,
  /aws_prod/i,
  /production/i,
  /\.vercel/i,
];

function isLocalHost(host) {
  const h = String(host || '').trim().toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  return false;
}

function assertLocalTarget(host, database) {
  if (!isLocalHost(host)) {
    console.error(
      'REFUSED: DB host is not local. Set DB_HOST to 127.0.0.1 or localhost (current target would be remote).'
    );
    process.exit(2);
  }
  for (const re of REMOTE_HOST_PATTERNS) {
    if (re.test(host)) {
      console.error('REFUSED: Host matches remote/production pattern.');
      process.exit(2);
    }
  }
  if (String(database || '').toLowerCase().includes('prod')) {
    console.error('REFUSED: Database name looks like production.');
    process.exit(2);
  }
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, 'utf8');
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

const envArgIdx = process.argv.indexOf('--env-file');
if (envArgIdx >= 0 && process.argv[envArgIdx + 1]) {
  loadEnvFile(path.resolve(process.cwd(), process.argv[envArgIdx + 1]));
} else {
  const serverEnv = path.resolve(__dirname, '../../server/.env');
  loadEnvFile(serverEnv);
}

const config = {
  host: process.env.MIGRATE_DB_HOST || process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'hallway_db',
  connectTimeout: 15000,
  multipleStatements: true,
};

assertLocalTarget(config.host, config.database);

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS support_bug_reports (
  id VARCHAR(32) PRIMARY KEY,
  issue_title VARCHAR(512) NOT NULL,
  issue_type VARCHAR(64) NOT NULL,
  module VARCHAR(64) NOT NULL,
  reporter_id VARCHAR(255) NOT NULL,
  reporter_name VARCHAR(255) NOT NULL,
  manager_id VARCHAR(255) NULL,
  suggested_severity VARCHAR(16) NOT NULL,
  severity VARCHAR(16) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Reported',
  description MEDIUMTEXT NOT NULL,
  expected_behaviour MEDIUMTEXT NOT NULL,
  steps_to_reproduce MEDIUMTEXT NOT NULL,
  evidence JSON NOT NULL,
  public_comments JSON NOT NULL,
  internal_notes JSON NOT NULL,
  activity JSON NOT NULL,
  fix_reference VARCHAR(512) NULL,
  resolution_summary MEDIUMTEXT NULL,
  super_admin_public_update MEDIUMTEXT NULL,
  duplicate_of_id VARCHAR(32) NULL,
  reported_at DATETIME NOT NULL,
  last_updated_at DATETIME NOT NULL,
  resolved_at DATETIME NULL,
  solved_at DATETIME NULL,
  reopen_deadline_at DATETIME NULL,
  INDEX idx_support_bugs_reporter (reporter_id),
  INDEX idx_support_bugs_status (status),
  INDEX idx_support_bugs_module (module),
  INDEX idx_support_bugs_reported (reported_at),
  INDEX idx_support_bugs_solved (solved_at),
  INDEX idx_support_bugs_reopen (reopen_deadline_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

const ALTER_CLAUSES = [
  'ADD COLUMN manager_id VARCHAR(255) NULL',
  "ADD COLUMN steps_to_reproduce MEDIUMTEXT NOT NULL DEFAULT ''",
  'ADD COLUMN solved_at DATETIME NULL',
  'ADD COLUMN reopen_deadline_at DATETIME NULL',
];

const EXPECTED_COLUMNS = [
  'id',
  'issue_title',
  'issue_type',
  'module',
  'reporter_id',
  'reporter_name',
  'manager_id',
  'suggested_severity',
  'severity',
  'status',
  'description',
  'expected_behaviour',
  'steps_to_reproduce',
  'evidence',
  'public_comments',
  'internal_notes',
  'activity',
  'fix_reference',
  'resolution_summary',
  'super_admin_public_update',
  'duplicate_of_id',
  'reported_at',
  'last_updated_at',
  'resolved_at',
  'solved_at',
  'reopen_deadline_at',
];

const JSON_COLUMNS = ['evidence', 'public_comments', 'internal_notes', 'activity'];

async function main() {
  console.log(`Target host: ${config.host}`);
  console.log(`Target database: ${config.database}`);
  console.log('(credentials not printed)');

  const conn = await mysql.createConnection(config);

  const [ann] = await conn.query(
    `SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = ? AND table_name = 'announcements'`,
    [config.database]
  );
  const [com] = await conn.query(
    `SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = ? AND table_name = 'comments'`,
    [config.database]
  );
  if (!ann[0]?.c || !com[0]?.c) {
    console.warn('WARN: announcements/comments not found in this schema — confirm hallway_db is correct.');
  }

  await conn.query(CREATE_TABLE);
  for (const clause of ALTER_CLAUSES) {
    try {
      await conn.query(`ALTER TABLE support_bug_reports ${clause}`);
    } catch {
      /* column exists */
    }
  }

  await conn.query(
    `UPDATE support_bug_reports SET status = 'Resolved' WHERE status = 'Closed'`
  );

  const [tables] = await conn.query(`SHOW TABLES LIKE 'support_bug_reports'`);
  if (!tables.length) {
    console.error('FAIL: support_bug_reports still missing after CREATE.');
    process.exit(1);
  }

  const [cols] = await conn.query(`DESCRIBE support_bug_reports`);
  const names = cols.map((r) => r.Field);
  const missing = EXPECTED_COLUMNS.filter((c) => !names.includes(c));
  const extra = names.filter((c) => !EXPECTED_COLUMNS.includes(c));

  const [indexes] = await conn.query(`SHOW INDEX FROM support_bug_reports`);
  const indexNames = [...new Set(indexes.map((r) => r.Key_name))];

  console.log('\n--- Verification ---');
  console.log(`Table exists: yes`);
  console.log(`Column count: ${names.length} (expected ${EXPECTED_COLUMNS.length})`);
  if (missing.length) console.log(`Missing columns: ${missing.join(', ')}`);
  if (extra.length) console.log(`Extra columns: ${extra.join(', ')}`);
  for (const jc of JSON_COLUMNS) {
    const row = cols.find((r) => r.Field === jc);
    console.log(`JSON column ${jc}: ${row?.Type || 'MISSING'}`);
  }
  console.log(`Indexes: ${indexNames.join(', ')}`);

  const testId = 'BUG-LOCAL-MIGRATION-TEST';
  await conn.query(`DELETE FROM support_bug_reports WHERE id = ?`, [testId]);
  const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
  await conn.query(
    `INSERT INTO support_bug_reports (
      id, issue_title, issue_type, module, reporter_id, reporter_name,
      suggested_severity, severity, status, description, expected_behaviour, steps_to_reproduce,
      evidence, public_comments, internal_notes, activity, reported_at, last_updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      testId,
      'Migration smoke test',
      'other',
      'Hallway',
      'migration@test.local',
      'Migration Test',
      'low',
      'medium',
      'Reported',
      'Local migration connectivity test.',
      'N/A',
      '1. Run bootstrap script',
      '[]',
      '[]',
      '[]',
      '[]',
      stamp,
      stamp,
    ]
  );
  const [readBack] = await conn.query(`SELECT id FROM support_bug_reports WHERE id = ?`, [
    testId,
  ]);
  await conn.query(`DELETE FROM support_bug_reports WHERE id = ?`, [testId]);
  console.log(`Read/write smoke test: ${readBack.length === 1 ? 'ok' : 'FAIL'}`);

  await conn.end();

  if (missing.length || names.length !== EXPECTED_COLUMNS.length) {
    process.exit(1);
  }
  console.log('\nSUCCESS: local support_bug_reports is ready.');
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});