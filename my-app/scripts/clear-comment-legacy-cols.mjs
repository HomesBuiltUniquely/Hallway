/**
 * DROP unused comments.author_avatar and comments.timestamp_text.
 * Run: node scripts/clear-comment-legacy-cols.mjs
 */
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection({
  host: process.env.DB_HOST || 'database-1.cl002gu0o5ft.ap-south-2.rds.amazonaws.com',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'admin',
  password: process.env.DB_PASSWORD || 'Hubinterior2019',
  database: process.env.DB_NAME || 'hallway_db',
});

for (const col of ['author_avatar', 'timestamp_text']) {
  try {
    await conn.query(`ALTER TABLE comments DROP COLUMN ${col}`);
    console.log('dropped comments.' + col);
  } catch (err) {
    console.log('skip comments.' + col + ':', err?.message || err);
  }
}

const [cols] = await conn.query(
  `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'comments'
   ORDER BY ORDINAL_POSITION`
);
console.log(
  'comments columns now:',
  cols.map((c) => c.COLUMN_NAME).join(', ')
);
await conn.end();
