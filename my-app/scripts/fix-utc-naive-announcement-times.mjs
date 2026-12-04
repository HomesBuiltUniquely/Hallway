/**
 * Vercel used to INSERT JS Date() into DATETIME with server TZ=UTC, so Hallway
 * "first seen" clocks showed morning IST for afternoon displays.
 *
 * Convert today's known UTC-naive booking stamps to IST wall-clock.
 * Run: node scripts/fix-utc-naive-announcement-times.mjs
 */
import mysql from 'mysql2/promise';

const c = await mysql.createConnection({
  host: process.env.DB_HOST || 'database-1.cl002gu0o5ft.ap-south-2.rds.amazonaws.com',
  user: process.env.DB_USER || 'admin',
  password: process.env.DB_PASSWORD || 'Hubinterior2019',
  database: process.env.DB_NAME || 'hallway_db',
  timezone: '+05:30',
  dateStrings: true,
});

const ids = [
  'crm-booking-51176d71-fc0d-4e9a-9633-2e3b1260b23c', // Danush — was 11:28 UTC wall
  'crm-booking-859d5ee9-c680-4221-ad38-e3f8f4235284', // Priti closed — was 09:54 UTC wall
];

for (const id of ids) {
  const [before] = await c.query(`SELECT created_at FROM announcements WHERE id = ?`, [id]);
  const prev = before?.[0]?.created_at;
  if (!prev) {
    console.log('missing', id);
    continue;
  }
  // Treat stored wall as UTC, rewrite as IST (+05:30).
  await c.query(
    `UPDATE announcements
     SET created_at = CONVERT_TZ(?, '+00:00', '+05:30')
     WHERE id = ?`,
    [prev, id]
  );
  const [after] = await c.query(`SELECT title, created_at FROM announcements WHERE id = ?`, [id]);
  console.log(`${id}: ${prev} → ${after[0].created_at} (${after[0].title})`);
}

await c.end();
