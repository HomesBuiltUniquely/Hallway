import { getPool, ensureHallwaySchema } from '../src/lib/db.ts';
import { purgeTokenStageBookingAnnouncements } from '../src/lib/hallwayConfirmedBookingGuard.ts';

const pool = getPool();
await ensureHallwaySchema();
const removed = await purgeTokenStageBookingAnnouncements(pool);
const [left] = await pool.query(
  `SELECT id, content FROM announcements
   WHERE content LIKE '%Naveen%' OR content LIKE '%Sankalp%'`
);
console.log(JSON.stringify({ removed, left }, null, 2));
process.exit(0);