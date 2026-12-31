/** Check whether a bug id exists on local vs configured .env.local host (hosts only in output). */
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bugId = process.argv[2] || 'BUG-1042';

function loadEnv(filePath) {
  const cfg = {};
  if (!fs.existsSync(filePath)) return cfg;
  for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    cfg[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return cfg;
}

async function countOnTarget(label, cfg) {
  const host = cfg.DB_HOST || '127.0.0.1';
  const conn = await mysql.createConnection({
    host,
    port: parseInt(cfg.DB_PORT || '3306', 10),
    user: cfg.DB_USER,
    password: cfg.DB_PASSWORD,
    database: cfg.DB_NAME || 'hallway_db',
  });
  const [rows] = await conn.query('SELECT id FROM support_bug_reports WHERE id = ?', [bugId]);
  await conn.end();
  console.log(`${label}: host=${host} database=${cfg.DB_NAME || 'hallway_db'} rows=${rows.length}`);
}

const serverEnv = loadEnv(path.resolve(__dirname, '../../server/.env'));
const localEnv = loadEnv(path.resolve(__dirname, '../.env.local'));

await countOnTarget('server.env (local MySQL)', serverEnv);
await countOnTarget('my-app.env.local (app runtime)', localEnv);