/**
 * Clear fake created_at from the one-time JSON→table migration (all same NOW()).
 * Real toggles keep their timestamps. NULL = unknown → UI hides relative time.
 */
import mysql from 'mysql2/promise';

const c = await mysql.createConnection({
  host: process.env.DB_HOST || 'database-1.cl002gu0o5ft.ap-south-2.rds.amazonaws.com',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'admin',
  password: process.env.DB_PASSWORD || 'Hubinterior2019',
  database: process.env.DB_NAME || 'hallway_db',
});

await c.query(`ALTER TABLE announcement_reactions MODIFY created_at DATETIME NULL`);

// Keep Susmita's real toggle; wipe the bulk migrate batch (same second cluster).
const [result] = await c.query(
  `UPDATE announcement_reactions
   SET created_at = NULL
   WHERE viewer_key <> 'susmita@hubinterior.com'
     AND created_at IS NOT NULL`
);

console.log('cleared fake backfill timestamps:', result.affectedRows);

const [rows] = await c.query(
  `SELECT viewer_key, created_at, updated_at FROM announcement_reactions ORDER BY updated_at`
);
console.table(rows);

await c.end();
