import { randomUUID } from 'node:crypto';
import mysql, { Pool } from 'mysql2/promise';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createdAtIsoFromDbValue, formatIstMysqlDatetime } from './hallwayFeedSort';

const DB_CONFIG = {
  host: process.env.DB_HOST || 'database-1.cl002gu0o5ft.ap-south-2.rds.amazonaws.com',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'admin',
  password: process.env.DB_PASSWORD || 'Hubinterior2019',
  database: process.env.DB_NAME || 'hallway_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  connectTimeout: 15000,
  ssl: undefined,
  // Hallway first-seen clocks are IST *wall digits* stored in MySQL.
  // announcements/comments.created_at were TIMESTAMP written under UTC (IST stuffed as UTC).
  // Session +05:30 shifted those walls (16:58 → 22:28 → UI "10:28 pm"). Keep UTC so
  // DATE_FORMAT returns the stored wall; API then pins +05:30 for clients.
  timezone: '+00:00',
  dateStrings: true,
};

// Global pool to avoid exhaustion in Next.js hot reload
declare global {
  // eslint-disable-next-line no-var
  var _hallwayDbPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var _hallwayDbPoolKey: string | undefined;
}

/** Safe for logs — host + database name only (no credentials). */
export function getDatabaseTargetInfo(): { host: string; port: number; database: string } {
  return {
    host: process.env.DB_HOST || 'database-1.cl002gu0o5ft.ap-south-2.rds.amazonaws.com',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    database: process.env.DB_NAME || 'hallway_db',
  };
}

export function getPool(): Pool {
  const currentHost = process.env.DB_HOST || 'database-1.cl002gu0o5ft.ap-south-2.rds.amazonaws.com';
  // Bump key when TZ strategy changes so hot-reload drops the old pool.
  const poolKey = `${currentHost}|utc+00:00|dateStrings|wall-ist`;
  if (!global._hallwayDbPool || global._hallwayDbPoolKey !== poolKey) {
    if (global._hallwayDbPool) {
      global._hallwayDbPool.end().catch(() => {});
    }
    global._hallwayDbPoolKey = poolKey;
    global._hallwayDbPool = mysql.createPool(DB_CONFIG);
    global._hallwayDbPool.on('connection', (conn) => {
      conn.query("SET time_zone = '+00:00'");
    });
  }
  return global._hallwayDbPool;
}

export const CATEGORY_COLORS: Record<string, string> = {
  announcement: 'var(--brand)',
  booking: '#10B981',
  quota: '#8B5CF6',
  performer: '#F59E0B',
  general: '#3B82F6',
};

export const DEFAULT_REACTIONS: Record<string, any> = {
  thumbsUp: 0,
  clap: 0,
  heart: 0,
  joy: 0,
  surprised: 0,
  pray: 0,
  fire: 0,
  party: 0,
  hundred: 0,
  rocket: 0,
  userThumbsUp: false,
  userClap: false,
  userHeart: false,
  userJoy: false,
  userSurprised: false,
  userPray: false,
  userFire: false,
  userParty: false,
  userHundred: false,
  userRocket: false,
  /** Map of viewer key → reaction type (per-user WhatsApp semantics) */
  byUser: {} as Record<string, string>,
  /** viewer_key → ISO created_at (hydrated from announcement_reactions; not persisted in JSON) */
  byUserAt: {} as Record<string, string>,
  /** viewer_key → display role (hydrated from announcement_reactions; not persisted in JSON) */
  byUserRole: {} as Record<string, string>,
  /** viewer_key → display name (from announcement_reactions.author_name) */
  byUserName: {} as Record<string, string>,
  /** viewer_key → profile photo URL (hydrated from DesignMod.users at read time) */
  byUserAvatar: {} as Record<string, string>,
};

const REACTION_COUNT_KEYS = [
  'thumbsUp',
  'clap',
  'heart',
  'joy',
  'surprised',
  'pray',
  'fire',
  'party',
  'hundred',
  'rocket',
] as const;

function userReactionKey(reactionType: string) {
  return 'user' + reactionType.charAt(0).toUpperCase() + reactionType.slice(1);
}

function reconcileReactionCountsFromByUser(byUser: Record<string, string>) {
  const counts: Record<string, number> = {};
  for (const type of Object.values(byUser)) {
    const t = String(type || '').trim();
    if (!t) continue;
    counts[t] = (counts[t] || 0) + 1;
  }
  return counts;
}

/** Persisted JSON must not include per-viewer user* flags (they broke multi-user counts). */
export function reactionsForPersistence(reactions: any) {
  const parsed = parseReactions(reactions);
  const byUser =
    parsed.byUser && typeof parsed.byUser === 'object'
      ? { ...(parsed.byUser as Record<string, string>) }
      : {};
  const fromMap = reconcileReactionCountsFromByUser(byUser);
  const stored: Record<string, unknown> = { byUser };
  for (const k of REACTION_COUNT_KEYS) {
    const legacy = Number(parsed[k]) || 0;
    const fromUsers = fromMap[k] || 0;
    stored[k] = Object.keys(byUser).length > 0 ? Math.max(legacy, fromUsers) : legacy;
  }
  // byUserAt / byUserRole live in announcement_reactions, never in JSON blob.
  return stored;
}

export function parseReactions(raw: any) {
  let reactions = { ...DEFAULT_REACTIONS };
  if (raw) {
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (typeof parsed === 'object' && parsed !== null) {
        reactions = { ...reactions, ...parsed };
      }
    } catch {
      // ignore JSON parse error
    }
  }
  const byUser =
    reactions.byUser && typeof reactions.byUser === 'object'
      ? (reactions.byUser as Record<string, string>)
      : {};
  if (Object.keys(byUser).length > 0) {
    const reconciled = reconcileReactionCountsFromByUser(byUser);
    for (const k of REACTION_COUNT_KEYS) {
      const orphan = Number(reactions[k]) || 0;
      reactions[k] = Math.max(orphan, reconciled[k] || 0);
    }
  }
  for (const k of REACTION_COUNT_KEYS) {
    delete reactions[userReactionKey(k)];
  }
  return reactions;
}

// ==========================================
// Persistent JSON Storage Fallback / Mirror
// ==========================================

/** Fixed files under src/data. A runtime-chosen path makes the server trace the whole project. */
const ANNOUNCEMENTS_JSON = path.join(process.cwd(), 'src', 'data', 'announcements.json');
const ANNOUNCEMENTS_SEED_JSON = path.join(process.cwd(), 'src', 'data', 'announcementsSeed.json');

function getJsonAnnouncements(): any[] {
  try {
    if (existsSync(/*turbopackIgnore: true*/ ANNOUNCEMENTS_JSON)) {
      const content = readFileSync(/*turbopackIgnore: true*/ ANNOUNCEMENTS_JSON, 'utf-8');
      return JSON.parse(content);
    }
    if (existsSync(/*turbopackIgnore: true*/ ANNOUNCEMENTS_SEED_JSON)) {
      const content = readFileSync(/*turbopackIgnore: true*/ ANNOUNCEMENTS_SEED_JSON, 'utf-8');
      const list = JSON.parse(content);
      saveJsonAnnouncements(list);
      return list;
    }
    return [];
  } catch (err) {
    console.error('Error reading JSON announcements:', err);
    return [];
  }
}

function saveJsonAnnouncements(data: any[]): boolean {
  try {
    const dir = path.dirname(ANNOUNCEMENTS_JSON);
    if (!existsSync(/*turbopackIgnore: true*/ dir)) {
      mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
    }
    writeFileSync(
      /*turbopackIgnore: true*/ ANNOUNCEMENTS_JSON,
      JSON.stringify(data, null, 2),
      'utf-8',
    );
    return true;
  } catch (err) {
    console.error('Error saving JSON announcements:', err);
    return false;
  }
}

// ==========================================
// Schema bootstrap (hallway_db)
// ==========================================

let _schemaReady: Promise<void> | null = null;

/**
 * announcements/comments.created_at were TIMESTAMP; IST walls were written under UTC.
 * Session +05:30 then displayed 16:58 as 22:28. Copy UTC wall digits into DATETIME.
 */
async function migrateTimestampWallsToDatetime(pool: ReturnType<typeof getPool>): Promise<void> {
  await pool.query(`SET time_zone = '+00:00'`);
  for (const table of ['announcements', 'comments'] as const) {
    try {
      const [cols] = await pool.query<any[]>(
        `SELECT DATA_TYPE AS dataType
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME = 'created_at'
         LIMIT 1`,
        [table]
      );
      const dataType = String(cols?.[0]?.dataType || cols?.[0]?.DATA_TYPE || '').toLowerCase();
      if (dataType !== 'timestamp') continue;
      const tmp = 'created_at_ist_wall';
      await pool.query(`ALTER TABLE ${table} ADD COLUMN ${tmp} DATETIME NULL`);
      await pool.query(`UPDATE ${table} SET ${tmp} = created_at`);
      await pool.query(`ALTER TABLE ${table} DROP COLUMN created_at`);
      await pool.query(
        `ALTER TABLE ${table} CHANGE ${tmp} created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`
      );
      console.info(`[hallway] migrated ${table}.created_at TIMESTAMP → DATETIME (UTC wall preserved)`);
    } catch (err: any) {
      console.warn(`[hallway] ${table}.created_at DATETIME migrate skipped:`, err?.message || err);
    }
  }
}

/** Ensure modern campaign columns exist; drop unused legacy voucher fields. */
async function migrateActiveCampaignColumns(pool: ReturnType<typeof getPool>): Promise<void> {
  const additions: [string, string][] = [
    ['image_url', 'VARCHAR(2048) NULL'],
    ['subtitle', 'VARCHAR(512) NULL'],
    ['button_link', 'VARCHAR(1024) NULL'],
    ['starts_at', 'DATE NULL'],
    ['ends_at', 'DATE NULL'],
    ['audience', "VARCHAR(64) NOT NULL DEFAULT 'All hubs'"],
    ['sort_order', 'INT NOT NULL DEFAULT 0'],
    ['created_at', 'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP'],
  ];
  for (const [col, def] of additions) {
    try {
      await pool.query(`ALTER TABLE active_campaign ADD COLUMN ${col} ${def}`);
    } catch {
      /* column exists */
    }
  }

  // One-time copy from old voucher columns → subtitle / ends_at / audience (if still present)
  try {
    const [cols] = await pool.query<any[]>(
      `SELECT COLUMN_NAME AS name
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'active_campaign'`
    );
    const names = new Set(
      (Array.isArray(cols) ? cols : []).map((c) => String(c.name || c.COLUMN_NAME || ''))
    );
    const has = (...c: string[]) => c.every((x) => names.has(x));

    if (has('description') || has('target_date') || has('branch_name')) {
      await pool.query(`
        UPDATE active_campaign SET
          subtitle = COALESCE(
            NULLIF(TRIM(subtitle), ''),
            ${has('description') ? 'description' : 'NULL'}
          ),
          ends_at = COALESCE(
            ends_at,
            ${has('target_date') ? 'DATE(target_date)' : 'NULL'}
          ),
          audience = CASE
            WHEN TRIM(COALESCE(audience, '')) = '' THEN
              ${
                has('branch_name')
                  ? `CASE WHEN TRIM(COALESCE(branch_name, '')) <> '' THEN TRIM(branch_name) ELSE 'All hubs' END`
                  : `'All hubs'`
              }
            ELSE audience
          END
      `);
    }

    // Legacy single-campaign voucher fields — unused by the image rail
    for (const col of [
      'branch_name',
      'description',
      'voucher_code',
      'discount_percent',
      'target_date',
    ]) {
      if (!names.has(col)) continue;
      try {
        await pool.query(`ALTER TABLE active_campaign DROP COLUMN ${col}`);
      } catch (err) {
        console.warn(
          `[hallway] active_campaign DROP ${col} skipped:`,
          (err as Error)?.message || err
        );
      }
    }
  } catch (err) {
    console.warn('[hallway] active_campaign legacy cleanup skipped:', (err as Error)?.message);
  }
}

let _crmDualSchemaReady: Promise<void> | null = null;

/** CRM.users columns for explicit Hallway dual-module grants (system of record). */
export async function ensureCrmDualModuleSchema(): Promise<void> {
  if (_crmDualSchemaReady) return _crmDualSchemaReady;
  _crmDualSchemaReady = (async () => {
    const pool = getPool();
    const crmDb = process.env.CRM_DB_NAME || 'CRM';
    const table = `${crmDb}.users`;
    for (const [col, def] of [
      ['hallway_dual_module', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['hallway_dual_home_default', 'VARCHAR(8) NULL'],
      ['hallway_dual_last_pair_ok_at', 'DATETIME NULL'],
    ] as const) {
      try {
        await pool.query(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
      } catch {
        /* column exists */
      }
    }
    try {
      await pool.query(
        `
        UPDATE ${table}
        SET hallway_dual_module = 1, hallway_dual_home_default = 'crm'
        WHERE hallway_dual_module = 0
          AND (
            LOWER(TRIM(COALESCE(email, ''))) LIKE '%ranjith%'
            OR LOWER(TRIM(COALESCE(username, ''))) LIKE '%ranjith%'
            OR LOWER(TRIM(COALESCE(full_name, ''))) LIKE '%ranjith%'
          )
        `
      );
      await pool.query(
        `
        UPDATE ${table}
        SET hallway_dual_module = 1, hallway_dual_home_default = 'design'
        WHERE hallway_dual_module = 0
          AND (
            LOWER(TRIM(COALESCE(email, ''))) LIKE '%susmita%'
            OR LOWER(TRIM(COALESCE(username, ''))) LIKE '%susmita%'
            OR LOWER(TRIM(COALESCE(full_name, ''))) LIKE '%susmita%'
          )
        `
      );
      // Explicit dual grant (email + username) — new admins like Dorothy; idempotent on restart.
      const [dorothyResult]: any = await pool.query(
        `
        UPDATE ${table}
        SET hallway_dual_module = 1, hallway_dual_home_default = 'crm'
        WHERE LOWER(TRIM(COALESCE(email, ''))) = 'dorothy@hubinterior.com'
          AND LOWER(TRIM(COALESCE(username, ''))) = 'dorothy'
        `
      );
      const dorothyRows = Number(dorothyResult?.affectedRows ?? 0);
      if (dorothyRows === 0) {
        console.warn(
          '[hallway] CRM dual-module: no row for dorothy@hubinterior.com / username Dorothy — grant skipped until row exists'
        );
      }
    } catch (err) {
      console.warn('[hallway] CRM dual-module seed skipped:', (err as Error)?.message || err);
    }
  })().catch((err) => {
    _crmDualSchemaReady = null;
    throw err;
  });
  return _crmDualSchemaReady;
}

export async function touchCrmDualPasswordPairOkAt(crmUserId: number): Promise<void> {
  if (!crmUserId) return;
  try {
    await ensureCrmDualModuleSchema();
    const pool = getPool();
    const crmDb = process.env.CRM_DB_NAME || 'CRM';
    await pool.query(
      `UPDATE ${crmDb}.users SET hallway_dual_last_pair_ok_at = UTC_TIMESTAMP() WHERE id = ? LIMIT 1`,
      [crmUserId]
    );
  } catch (err) {
    console.warn('[hallway] touchCrmDualPasswordPairOkAt skipped:', (err as Error)?.message || err);
  }
}

async function migrateCelebrationMilestones(pool: ReturnType<typeof getPool>): Promise<void> {
  try {
    await pool.query(
      `ALTER TABLE celebration_events ADD COLUMN milestone VARCHAR(32) NOT NULL DEFAULT 'token'`
    );
  } catch {
    /* column exists */
  }
  try {
    await pool.query(`ALTER TABLE celebration_events DROP INDEX uq_celebration_booking`);
  } catch {
    /* already migrated */
  }
  try {
    await pool.query(
      `ALTER TABLE celebration_events ADD UNIQUE KEY uq_celebration_booking_milestone (booking_id, milestone)`
    );
  } catch {
    /* already exists */
  }
}

/** Ensure announcements + comments tables exist before any write/read. */
export async function ensureHallwaySchema(): Promise<void> {
  if (_schemaReady) return _schemaReady;
  _schemaReady = (async () => {
    const pool = getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS announcements (
        id VARCHAR(191) PRIMARY KEY,
        type VARCHAR(64) NOT NULL DEFAULT 'announcement',
        category_color VARCHAR(64) NULL,
        title TEXT NOT NULL,
        timestamp_text VARCHAR(128) NULL,
        author_name VARCHAR(255) NULL,
        author_avatar TEXT NULL,
        author_team VARCHAR(255) NULL,
        content MEDIUMTEXT NULL,
        quota_progress JSON NULL,
        reactions JSON NULL,
        comments_count INT NOT NULL DEFAULT 0,
        department VARCHAR(128) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_announcements_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS comments (
        id VARCHAR(191) PRIMARY KEY,
        announcement_id VARCHAR(191) NOT NULL,
        author_name VARCHAR(255) NULL,
        author_handle VARCHAR(255) NULL,
        author_role VARCHAR(255) NULL,
        content MEDIUMTEXT NOT NULL,
        likes INT NOT NULL DEFAULT 0,
        user_liked TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_comments_announcement (announcement_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS active_campaign (
        id VARCHAR(191) PRIMARY KEY,
        title VARCHAR(512) NOT NULL,
        subtitle VARCHAR(512) NULL,
        image_url VARCHAR(2048) NULL,
        button_link VARCHAR(1024) NULL,
        starts_at DATE NULL,
        ends_at DATE NULL,
        audience VARCHAR(64) NOT NULL DEFAULT 'All hubs',
        sort_order INT NOT NULL DEFAULT 0,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS celebration_events (
        id VARCHAR(64) PRIMARY KEY,
        booking_id VARCHAR(64) NOT NULL,
        celebration_type VARCHAR(32) NOT NULL,
        salesperson_name VARCHAR(255) NOT NULL,
        branch_name VARCHAR(255) NULL,
        customer_name VARCHAR(255) NULL,
        quote_amount DECIMAL(14,2) NOT NULL,
        announcement_id VARCHAR(191) NOT NULL,
        occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        milestone VARCHAR(32) NOT NULL DEFAULT 'token',
        UNIQUE KEY uq_celebration_booking_milestone (booking_id, milestone),
        INDEX idx_celebration_occurred (occurred_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS celebration_receipts (
        event_id VARCHAR(64) NOT NULL,
        viewer_key VARCHAR(191) NOT NULL,
        seen_at DATETIME NULL,
        congratulated_at DATETIME NULL,
        PRIMARY KEY (event_id, viewer_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS celebration_viewer_cursors (
        viewer_key VARCHAR(191) NOT NULL PRIMARY KEY,
        baseline_at DATETIME NOT NULL,
        reactivated_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    try {
      await pool.query(
        `ALTER TABLE celebration_events ADD COLUMN suppressed TINYINT(1) NOT NULL DEFAULT 0`
      );
    } catch {
      /* column exists */
    }
    await pool.query(`
      CREATE TABLE IF NOT EXISTS announcement_reactions (
        announcement_id VARCHAR(191) NOT NULL,
        viewer_key VARCHAR(255) NOT NULL,
        author_name VARCHAR(255) NULL,
        author_role VARCHAR(255) NULL,
        reaction_type VARCHAR(32) NOT NULL,
        created_at DATETIME NULL,
        updated_at DATETIME NOT NULL,
        PRIMARY KEY (announcement_id, viewer_key),
        INDEX idx_reactions_announcement (announcement_id),
        INDEX idx_reactions_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    try {
      // Legacy JSON reactions had no timestamp — NULL means "unknown", hide relative time in UI.
      await pool.query(`ALTER TABLE announcement_reactions MODIFY created_at DATETIME NULL`);
    } catch {
      /* already nullable */
    }
    // TIMESTAMP + session TZ shifted IST walls. Convert to DATETIME while session is UTC so
    // the stored wall digits (e.g. 16:58) become true DATETIME walls and never shift again.
    await migrateTimestampWallsToDatetime(pool);
    // Drop unused legacy comment columns (time = created_at; avatar = initials in UI).
    for (const col of ['author_avatar', 'timestamp_text'] as const) {
      try {
        await pool.query(`ALTER TABLE comments DROP COLUMN ${col}`);
      } catch {
        /* already dropped */
      }
    }
  await migrateCelebrationMilestones(pool);
    await migrateActiveCampaignColumns(pool);
  })().catch((err) => {
    _schemaReady = null;
    throw err;
  });
  return _schemaReady;
}

// ==========================================
// Database / Persistent CRUD Operations
// ==========================================

/** Comments: time from created_at; avatar filled later from DesignMod.profileImage (read-time). */
function mapCommentRow(c: any) {
  const createdAt = c.created_at_wall || c.created_at
    ? createdAtIsoFromDbValue(c.created_at_wall || c.created_at)
    : c.createdAt
      ? String(c.createdAt)
      : new Date().toISOString();
  return {
    id: c.id,
    authorName: c.author_name ?? c.authorName,
    authorHandle: c.author_handle ?? c.authorHandle,
    authorAvatar: '',
    authorRole: c.author_role || c.authorRole || 'Team member',
    content: c.content,
    timestamp: '',
    createdAt,
    likes: c.likes || 0,
    userLiked: Boolean(c.user_liked ?? c.userLiked),
  };
}


export async function getAnnouncements() {
  try {
    const pool = getPool();
    await ensureHallwaySchema();
    try {
      const { purgeTokenStageBookingAnnouncements } = await import('./hallwayConfirmedBookingGuard');
      await purgeTokenStageBookingAnnouncements(pool);
    } catch (purgeErr) {
      console.warn('[hallway] token booking purge skipped:', purgeErr);
    }
    const [rows] = await pool.query<any[]>(
      `SELECT a.*,
              DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
       FROM announcements a
       WHERE a.id NOT LIKE 'crm-booking-token-%'
       ORDER BY a.created_at DESC, a.id DESC`
    );

    // If MySQL has 0 rows, auto-seed from JSON storage into MySQL
    if (rows.length === 0) {
      const jsonList = getJsonAnnouncements();
      for (const item of jsonList) {
        try {
          await ensureAnnouncementExists(pool, item.id, item);
        } catch {
          // ignore seed errors
        }
      }
      const [seededRows] = await pool.query<any[]>(
        `SELECT a.*,
                DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
         FROM announcements a
         WHERE a.id NOT LIKE 'crm-booking-token-%'
         ORDER BY a.created_at DESC, a.id DESC`
      );
      rows.push(...seededRows);
    }

    const announcements = [];
    for (const row of rows) {
      const [comments] = await pool.query<any[]>(
        `SELECT c.*,
                DATE_FORMAT(c.created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
         FROM comments c WHERE c.announcement_id = ? ORDER BY c.created_at DESC`,
        [row.id]
      );

      let quotaProgress = null;
      if (row.quota_progress) {
        quotaProgress = typeof row.quota_progress === 'string' ? JSON.parse(row.quota_progress) : row.quota_progress;
      }

      const reactionRows = await loadAnnouncementReactionRows(row.id, pool);
      const reactions = hydrateReactionsFromRows(row.reactions, reactionRows);

      announcements.push({
        id: row.id,
        type: row.type || 'announcement',
        categoryColor: row.category_color || CATEGORY_COLORS[row.type] || '#3B82F6',
        title: row.title,
        timestamp: row.timestamp_text || 'Just Now',
        createdAt: createdAtIsoFromDbValue(row.created_at_wall || row.created_at),
        author: {
          name: row.author_name || 'Leadership',
          avatar: row.author_avatar || '',
          team: row.author_team || `${row.department || 'Sales'} Hub`,
        },
        content: row.content,
        quotaProgress,
        reactions,
        commentsCount: comments.length,
        department: row.department || 'Sales',
        comments: comments.map(mapCommentRow),
      });
    }

    return await enrichAnnouncementsEngagementFromDesign(announcements);
  } catch (err: any) {
    console.warn('MySQL read error, using persistent JSON storage fallback:', err?.message || err);
  }

  // Fallback: Read from persistent JSON storage
  const list = getJsonAnnouncements();
  return list.sort((a, b) => {
    const getTime = (p: any) => {
      if (p.createdAt) {
        const t = new Date(p.createdAt).getTime();
        if (!isNaN(t)) return t;
      }
      if (p.id && String(p.id).startsWith('post-')) {
        const num = Number(String(p.id).replace('post-', ''));
        if (!isNaN(num)) return num;
      }
      return 0;
    };
    return getTime(b) - getTime(a);
  });
}

export async function getAnnouncementById(id: string) {
  try {
    const pool = getPool();
    await ensureHallwaySchema();
    const [rows] = await pool.query<any[]>(
      `SELECT a.*,
              DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
       FROM announcements a WHERE a.id = ?`,
      [id]
    );
    if (rows.length > 0) {
      const row = rows[0];
      const [comments] = await pool.query<any[]>(
        `SELECT c.*,
                DATE_FORMAT(c.created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
         FROM comments c WHERE c.announcement_id = ? ORDER BY c.created_at DESC`,
        [row.id]
      );

      let quotaProgress = null;
      if (row.quota_progress) {
        quotaProgress = typeof row.quota_progress === 'string' ? JSON.parse(row.quota_progress) : row.quota_progress;
      }

      const reactionRows = await loadAnnouncementReactionRows(row.id, pool);
      const reactions = hydrateReactionsFromRows(row.reactions, reactionRows);

      const [enriched] = await enrichAnnouncementsEngagementFromDesign([
        {
          id: row.id,
          type: row.type || 'announcement',
          categoryColor: row.category_color || CATEGORY_COLORS[row.type] || '#3B82F6',
          title: row.title,
          timestamp: row.timestamp_text || 'Just Now',
          createdAt: createdAtIsoFromDbValue(row.created_at_wall || row.created_at),
          author: {
            name: row.author_name || 'Leadership',
            avatar: row.author_avatar || '',
            team: row.author_team || `${row.department || 'Sales'} Hub`,
          },
          content: row.content,
          quotaProgress,
          reactions,
          commentsCount: comments.length,
          department: row.department || 'Sales',
          comments: comments.map(mapCommentRow),
        },
      ]);
      return enriched;
    }
  } catch (err: any) {
    console.warn('MySQL getById error, using JSON fallback:', err?.message || err);
  }

  // Fallback: Read from JSON
  const list = getJsonAnnouncements();
  return list.find((a) => a.id === id) || null;
}

export interface CreateAnnouncementInput {
  title: string;
  content: string;
  type?: 'booking' | 'quota' | 'performer' | 'announcement' | 'general';
  categoryColor?: string;
  department?: string;
  author?: {
    name?: string;
    avatar?: string;
    team?: string;
  };
  quotaProgress?: {
    current: number;
    target: number;
    label: string;
    percentage: number;
  } | null;
}

export async function createAnnouncement(data: CreateAnnouncementInput) {
  const id = 'post-' + Date.now();
  const type = data.type || 'announcement';
  const categoryColor = data.categoryColor || CATEGORY_COLORS[type] || '#3B82F6';
  const authorName = data.author?.name || 'Leadership';
  const authorAvatar = data.author?.avatar || '';
  const authorTeam = data.author?.team || `${data.department || 'HQ'} Hub`;
  const department = data.department || 'Sales';
  const reactions = { ...DEFAULT_REACTIONS };
  const quotaProgressJson = data.quotaProgress ? JSON.stringify(data.quotaProgress) : null;
  const nowMysql = formatIstMysqlDatetime();
  const nowIso = createdAtIsoFromDbValue(nowMysql);

  try {
    const pool = getPool();
    await ensureHallwaySchema();
    await pool.query(
      `INSERT INTO announcements (
        id, type, category_color, title, timestamp_text,
        author_name, author_avatar, author_team,
        content, quota_progress, reactions, comments_count, department, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        type,
        categoryColor,
        data.title.trim(),
        'Just Now',
        authorName,
        authorAvatar,
        authorTeam,
        data.content.trim(),
        quotaProgressJson,
        JSON.stringify(reactions),
        0,
        department,
        nowMysql,
      ]
    );

    const created = await getAnnouncementById(id);
    if (created) {
      // Also mirror to JSON
      try {
        const list = getJsonAnnouncements();
        list.unshift(created);
        saveJsonAnnouncements(list);
      } catch {
        // ignore
      }
      return created;
    }
  } catch (err: any) {
    console.warn('MySQL create error, falling back to JSON:', err?.message || err);
  }

  // Fallback: Save to JSON
  const newPost = {
    id,
    type,
    categoryColor,
    title: data.title.trim(),
    timestamp: 'Just now',
    createdAt: nowIso,
    author: {
      name: authorName,
      avatar: authorAvatar,
      team: authorTeam,
    },
    content: data.content.trim(),
    quotaProgress: data.quotaProgress || null,
    reactions,
    commentsCount: 0,
    department,
    comments: [],
  };

  const list = getJsonAnnouncements();
  list.unshift(newPost);
  saveJsonAnnouncements(list);
  return newPost;
}

export async function ensureAnnouncementExists(
  pool: Pool,
  id: string,
  defaults?: {
    title?: string;
    type?: string;
    authorName?: string;
    authorTeam?: string;
    authorAvatar?: string;
    categoryColor?: string;
    content?: string;
    department?: string;
    quotaProgress?: any;
    author?: { name?: string; avatar?: string; team?: string };
    createdAt?: string | Date;
    timestampText?: string;
  }
) {
  await ensureHallwaySchema();
  const [rows] = await pool.query<any[]>('SELECT id, title, content FROM announcements WHERE id = ?', [id]);
  if (rows.length === 0) {
    const type = defaults?.type || 'booking';
    const title = defaults?.title || 'CRM Live Update';
    const categoryColor = defaults?.categoryColor || CATEGORY_COLORS[type] || '#10B981';
    const authorName = defaults?.author?.name || defaults?.authorName || 'Sales Executive';
    const authorAvatar =
      defaults?.author?.avatar ||
      defaults?.authorAvatar ||
      '';
    const authorTeam = defaults?.author?.team || defaults?.authorTeam || 'Sales Hub';
    const content = defaults?.content || 'Live event synced from CRM.';
    const department = defaults?.department || 'Sales';
    const quotaProgressJson = defaults?.quotaProgress ? JSON.stringify(defaults.quotaProgress) : null;
    // Always IST wall-clock string — Vercel UTC Date objects used to stamp wrong am clocks.
    const insertAt = formatIstMysqlDatetime(defaults?.createdAt ?? new Date());
    const timestampText = String(defaults?.timestampText || 'Live').trim() || 'Live';

    await pool.query(
      `INSERT INTO announcements (
        id, type, category_color, title, timestamp_text,
        author_name, author_avatar, author_team,
        content, quota_progress, reactions, comments_count, department, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        type,
        categoryColor,
        title,
        timestampText,
        authorName,
        authorAvatar,
        authorTeam,
        content,
        quotaProgressJson,
        JSON.stringify(DEFAULT_REACTIONS),
        0,
        department,
        insertAt,
      ]
    );
  } else if (defaults?.title && (rows[0].title === 'CRM Live Update' || rows[0].content === 'Live event synced from CRM.')) {
    // If it was inserted previously with fallback placeholder text, update it with the authentic metadata
    const quotaProgressJson = defaults?.quotaProgress ? JSON.stringify(defaults.quotaProgress) : null;
    await pool.query(
      `UPDATE announcements SET title = ?, content = ?, type = ?, category_color = ?, author_name = ?, author_team = ?, department = ?, quota_progress = COALESCE(?, quota_progress) WHERE id = ?`,
      [
        defaults.title,
        defaults.content || rows[0].content,
        defaults.type || 'booking',
        defaults.categoryColor || '#10B981',
        defaults.author?.name || defaults.authorName || 'Sales Executive',
        defaults.author?.team || defaults.authorTeam || 'Sales Hub',
        defaults.department || 'Sales',
        quotaProgressJson,
        id,
      ]
    );
  }
}

function crmFeedTimestampText(item: {
  timestamp?: string;
}): string | null {
  const ts = String(item.timestamp || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts.slice(0, 10))) return ts.slice(0, 10);
  if (ts.startsWith('Week of') || ts.startsWith('Month of')) return ts;
  return null;
}

/** Keep timestamp_text aligned with CRM recognition (never changes created_at). */
async function syncCrmRecognitionTimestampText(
  pool: Pool,
  id: string,
  timestampText: string | null
): Promise<void> {
  if (!timestampText) return;
  const crmId = String(id || '');
  const isBooking = crmId.startsWith('crm-booking-');
  const isPeriod =
    crmId.startsWith('crm-weekly-top-') ||
    crmId.startsWith('crm-monthly-top-') ||
    crmId.startsWith('crm-month-milestone-');
  if (!isBooking && !isPeriod) return;
  if (isBooking && /^\d{4}-\d{2}-\d{2}$/.test(timestampText)) {
    // Never move recognition later — CRM delete/re-enter must not eject a deal from its scored week.
    await pool.query(
      `UPDATE announcements
       SET timestamp_text = CASE
         WHEN timestamp_text REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
              AND timestamp_text <= ?
           THEN timestamp_text
         ELSE ?
       END
       WHERE id = ?`,
      [timestampText.slice(0, 10), timestampText.slice(0, 10), id]
    );
    return;
  }
  if (isPeriod) {
    await pool.query(
      `UPDATE announcements
       SET timestamp_text = ?
       WHERE id = ?
         AND (timestamp_text IS NULL OR timestamp_text IN ('Live', 'Just Now', 'Just now', 'Recent'))`,
      [timestampText, id]
    );
  }
}

export async function listPersistedBookingAnnouncementIds(pool: Pool): Promise<string[]> {
  await ensureHallwaySchema();
  const [rows] = await pool.query<any[]>(
    `SELECT id FROM announcements
     WHERE id LIKE 'crm-booking-%' AND id NOT LIKE 'crm-booking-token-%'`
  );
  return rows.map((r) => String(r.id));
}

export type BookingWinnerCopy = {
  title: string;
  content: string;
  timestampText?: string | null;
  author?: { name?: string; team?: string };
  department?: string;
};

/** Merge legacy crm-booking-{recordId} announcements into canonical id (newest copy, merged engagement). */
export async function mergeBookingAnnouncementAliases(
  pool: Pool,
  canonicalId: string,
  legacyIds: string[],
  winnerCopy: BookingWinnerCopy
): Promise<void> {
  const canon = String(canonicalId || '').trim();
  if (!canon) return;
  const legacy = [
    ...new Set(
      legacyIds
        .map((x) => String(x || '').trim())
        .filter((id) => id && id !== canon)
    ),
  ];

  await ensureHallwaySchema();
  const { mergeAnnouncementReactionsJson } = await import('./hallwayAnnouncementMerge');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await ensureAnnouncementExists(pool, canon, {
      title: winnerCopy.title,
      content: winnerCopy.content,
      type: 'booking',
      department: winnerCopy.department || 'Sales',
      author: winnerCopy.author,
      timestampText: winnerCopy.timestampText || 'Live',
    });

    const ts =
      winnerCopy.timestampText && /^\d{4}-\d{2}-\d{2}$/.test(winnerCopy.timestampText.slice(0, 10))
        ? winnerCopy.timestampText.slice(0, 10)
        : null;
    if (ts) {
      await conn.query(
        `UPDATE announcements SET title = ?, content = ?,
          timestamp_text = CASE
            WHEN timestamp_text REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                 AND timestamp_text <= ?
              THEN timestamp_text
            ELSE ?
          END,
          author_name = COALESCE(?, author_name), author_team = COALESCE(?, author_team) WHERE id = ?`,
        [
          winnerCopy.title,
          winnerCopy.content,
          ts,
          ts,
          winnerCopy.author?.name ?? null,
          winnerCopy.author?.team ?? null,
          canon,
        ]
      );
    } else {
      await conn.query(
        `UPDATE announcements SET title = ?, content = ?,
          author_name = COALESCE(?, author_name), author_team = COALESCE(?, author_team) WHERE id = ?`,
        [
          winnerCopy.title,
          winnerCopy.content,
          winnerCopy.author?.name ?? null,
          winnerCopy.author?.team ?? null,
          canon,
        ]
      );
    }

    const allIds = [canon, ...legacy];
    const placeholders = allIds.map(() => '?').join(',');
    const [annRows] = await conn.query<any[]>(
      `SELECT id, reactions, created_at,
              DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
       FROM announcements WHERE id IN (${placeholders})`,
      allIds
    );
    const mergedReactions = mergeAnnouncementReactionsJson(
      ...(Array.isArray(annRows) ? annRows.map((r) => r.reactions) : [])
    );
    await conn.query(`UPDATE announcements SET reactions = ? WHERE id = ?`, [
      JSON.stringify(mergedReactions),
      canon,
    ]);

    let earliestMs = Number.POSITIVE_INFINITY;
    for (const r of Array.isArray(annRows) ? annRows : []) {
      const wall = r.created_at_wall || r.created_at;
      if (!wall) continue;
      const ms = new Date(createdAtIsoFromDbValue(wall)).getTime();
      if (Number.isFinite(ms) && ms < earliestMs) earliestMs = ms;
    }
    if (Number.isFinite(earliestMs)) {
      await conn.query(`UPDATE announcements SET created_at = ? WHERE id = ?`, [
        formatIstMysqlDatetime(new Date(earliestMs)),
        canon,
      ]);
    }

    for (const lid of legacy) {
      await conn.query(`UPDATE comments SET announcement_id = ? WHERE announcement_id = ?`, [canon, lid]);
    }

    for (const lid of legacy) {
      const [rxRows] = await conn.query<any[]>(
        `SELECT viewer_key, author_name, author_role, reaction_type, created_at, updated_at
         FROM announcement_reactions WHERE announcement_id = ?`,
        [lid]
      );
      for (const row of Array.isArray(rxRows) ? rxRows : []) {
        await conn.query(
          `INSERT INTO announcement_reactions (
            announcement_id, viewer_key, author_name, author_role, reaction_type, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            reaction_type = IF(
              COALESCE(VALUES(updated_at), VALUES(created_at)) >= COALESCE(updated_at, created_at),
              VALUES(reaction_type),
              reaction_type
            ),
            author_name = COALESCE(VALUES(author_name), author_name),
            author_role = COALESCE(VALUES(author_role), author_role),
            updated_at = GREATEST(
              COALESCE(VALUES(updated_at), VALUES(created_at)),
              COALESCE(updated_at, created_at)
            )`,
          [
            canon,
            row.viewer_key,
            row.author_name,
            row.author_role,
            row.reaction_type,
            row.created_at,
            row.updated_at,
          ]
        );
      }
      await conn.query(`DELETE FROM announcement_reactions WHERE announcement_id = ?`, [lid]);
      await conn.query(`UPDATE celebration_events SET announcement_id = ? WHERE announcement_id = ?`, [
        canon,
        lid,
      ]);
      await conn.query(`DELETE FROM announcements WHERE id = ?`, [lid]);
    }

    await conn.query(
      `DELETE c1 FROM comments c1
       INNER JOIN comments c2
         ON c1.announcement_id = c2.announcement_id
        AND c1.author_handle = c2.author_handle
        AND LOWER(TRIM(c1.content)) = LOWER(TRIM(c2.content))
        AND c1.id < c2.id
       WHERE c1.announcement_id = ?`,
      [canon]
    );

    await conn.query(
      `UPDATE announcements SET comments_count = (SELECT COUNT(*) FROM comments WHERE announcement_id = ?) WHERE id = ?`,
      [canon, canon]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function patchBookingAnnouncementCopy(
  pool: Pool,
  id: string,
  title: string,
  content: string,
  timestampText?: string | null,
  author?: { name?: string; team?: string } | null
): Promise<void> {
  await ensureHallwaySchema();
  const authorName = author?.name ? String(author.name).trim() : '';
  const authorTeam = author?.team ? String(author.team).trim() : '';
  if (timestampText && /^\d{4}-\d{2}-\d{2}$/.test(timestampText.slice(0, 10))) {
    const ymd = timestampText.slice(0, 10);
    if (authorName) {
      await pool.query(
        `UPDATE announcements
         SET title = ?, content = ?,
             author_name = ?, author_team = COALESCE(NULLIF(?, ''), author_team),
             timestamp_text = CASE
               WHEN timestamp_text REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                    AND timestamp_text <= ?
                 THEN timestamp_text
               ELSE ?
             END
         WHERE id = ?`,
        [title, content, authorName, authorTeam, ymd, ymd, id]
      );
      return;
    }
    await pool.query(
      `UPDATE announcements
       SET title = ?, content = ?,
           timestamp_text = CASE
             WHEN timestamp_text REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                  AND timestamp_text <= ?
               THEN timestamp_text
             ELSE ?
           END
       WHERE id = ?`,
      [title, content, ymd, ymd, id]
    );
    return;
  }
  if (authorName) {
    await pool.query(
      `UPDATE announcements
       SET title = ?, content = ?,
           author_name = ?, author_team = COALESCE(NULLIF(?, ''), author_team)
       WHERE id = ?`,
      [title, content, authorName, authorTeam, id]
    );
    return;
  }
  await pool.query(`UPDATE announcements SET title = ?, content = ? WHERE id = ?`, [title, content, id]);
}

/** Load persisted Hallway first-seen times so feed coalesce can gate weekly honors. */
export async function hydrateCrmFeedHallwayCreatedAt(
  pool: Pool,
  feed: { id?: string; createdAt?: string }[]
): Promise<void> {
  const ids = feed.map((i) => String(i?.id || '')).filter((id) => id.startsWith('crm-'));
  if (ids.length === 0) return;
  const placeholders = ids.map(() => '?').join(',');
  const [rows] = await pool.query<any[]>(
    `SELECT id,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall,
            created_at
     FROM announcements WHERE id IN (${placeholders})`,
    ids
  );
  const byId = new Map<string, string>();
  for (const r of rows) {
    if (!r?.id || !(r.created_at_wall || r.created_at)) continue;
    byId.set(String(r.id), createdAtIsoFromDbValue(r.created_at_wall || r.created_at));
  }
  for (const item of feed) {
    const id = String(item?.id || '');
    const iso = byId.get(id);
    if (!iso) continue;
    const isBoard =
      id.startsWith('crm-weekly-top-') ||
      id.startsWith('crm-monthly-top-') ||
      id.startsWith('crm-month-milestone-');
    if (isBoard && item.createdAt) {
      const canon = new Date(item.createdAt).getTime();
      const db = new Date(iso).getTime();
      if (Number.isFinite(canon) && Number.isFinite(db) && canon >= db) continue;
    }
    item.createdAt = iso;
  }
}

/** First-seen CRM feed card: persist immutable created_at; return ISO for sort + footer. */
export async function ensureCrmFeedAnnouncementTimestamp(
  pool: Pool,
  item: {
    id: string;
    title?: string;
    type?: string;
    registerKind?: string;
    content?: string;
    createdAt?: string;
    timestamp?: string;
    author?: { name?: string; team?: string };
    department?: string;
  }
): Promise<string> {
  await ensureHallwaySchema();
  const timestampText = crmFeedTimestampText(item);
  const [rows] = await pool.query<any[]>(
    `SELECT created_at,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
     FROM announcements WHERE id = ?`,
    [item.id]
  );
  const kind = String(item.registerKind || item.type || '').toLowerCase();
  const id = String(item.id || '');
  const isPeriod =
    kind === 'weekly' ||
    kind === 'monthly' ||
    kind === 'milestone' ||
    id.startsWith('crm-weekly-top-') ||
    id.startsWith('crm-monthly-top-') ||
    id.startsWith('crm-month-milestone-');

  if (rows.length > 0 && (rows[0].created_at_wall || rows[0].created_at)) {
    await syncCrmRecognitionTimestampText(pool, item.id, timestampText);
    const persisted = createdAtIsoFromDbValue(rows[0].created_at_wall || rows[0].created_at);
    if (isPeriod && item.createdAt) {
      const canon = new Date(item.createdAt).getTime();
      const db = new Date(persisted).getTime();
      if (Number.isFinite(canon) && Number.isFinite(db) && canon >= db) {
        return item.createdAt;
      }
    }
    return persisted;
  }

  let insertAt: Date | string = new Date();
  if (item.createdAt) {
    const parsed = new Date(item.createdAt);
    if (!Number.isNaN(parsed.getTime())) insertAt = parsed;
  } else if (
    !isPeriod &&
    timestampText &&
    /^\d{4}-\d{2}-\d{2}$/.test(timestampText.slice(0, 10))
  ) {
    // Booking cards: first-seen = recognition day (never "now" on restore/reinsert).
    insertAt = `${timestampText.slice(0, 10)}T12:00:00+05:30`;
  }

  const postType =
    kind === 'weekly' || kind === 'monthly' || id.startsWith('crm-weekly-top-') || id.startsWith('crm-monthly-top-')
      ? 'performer'
      : kind === 'milestone' || id.startsWith('crm-month-milestone-')
        ? 'quota'
        : 'booking';

  await ensureAnnouncementExists(pool, item.id, {
    title: item.title,
    type: postType,
    content: item.content,
    department: item.department || 'Sales',
    author: item.author,
    createdAt: insertAt,
    timestampText: timestampText || 'Live',
  });
  await syncCrmRecognitionTimestampText(pool, item.id, timestampText);

  const [after] = await pool.query<any[]>(
    `SELECT created_at,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
     FROM announcements WHERE id = ?`,
    [item.id]
  );
  if (after.length > 0 && (after[0].created_at_wall || after[0].created_at)) {
    return createdAtIsoFromDbValue(after[0].created_at_wall || after[0].created_at);
  }
  return createdAtIsoFromDbValue(formatIstMysqlDatetime(insertAt));
}

export function ensureJsonAnnouncement(
  id: string,
  defaults?: {
    title?: string;
    type?: string;
    authorName?: string;
    authorTeam?: string;
    authorAvatar?: string;
    categoryColor?: string;
    content?: string;
    department?: string;
    quotaProgress?: any;
    author?: { name?: string; avatar?: string; team?: string };
  }
) {
  const list = getJsonAnnouncements();
  let post = list.find((a) => a.id === id);
  if (!post) {
    const nowIso = new Date().toISOString();
    const type = defaults?.type || 'booking';
    const authorName = defaults?.author?.name || defaults?.authorName || 'Sales Executive';
    const authorAvatar =
      defaults?.author?.avatar ||
      defaults?.authorAvatar ||
      '';
    const authorTeam = defaults?.author?.team || defaults?.authorTeam || 'Sales Hub';

    post = {
      id,
      type,
      categoryColor: defaults?.categoryColor || CATEGORY_COLORS[type] || '#10B981',
      title: defaults?.title || 'CRM Live Update',
      timestamp: 'Live',
      createdAt: nowIso,
      author: {
        name: authorName,
        avatar: authorAvatar,
        team: authorTeam,
      },
      content: defaults?.content || 'Live event synced from CRM.',
      quotaProgress: defaults?.quotaProgress || null,
      reactions: { ...DEFAULT_REACTIONS },
      commentsCount: 0,
      department: defaults?.department || 'Sales',
      comments: [],
    };
    list.unshift(post);
    saveJsonAnnouncements(list);
  } else if (defaults?.title && (post.title === 'CRM Live Update' || post.content === 'Live event synced from CRM.')) {
    post.title = defaults.title;
    if (defaults.content) post.content = defaults.content;
    if (defaults.type) post.type = defaults.type;
    if (defaults.categoryColor) post.categoryColor = defaults.categoryColor;
    if (defaults.quotaProgress) post.quotaProgress = defaults.quotaProgress;
    saveJsonAnnouncements(list);
  }
  return post;
}

export async function addComment(
  announcementId: string,
  commentData: {
    content: string;
    authorName?: string;
    authorHandle?: string;
    authorAvatar?: string;
    authorRole?: string;
  },
  postMetadata?: any
) {
  const commentId = 'comm-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
  const name = commentData.authorName || 'Ranjith';
  const handle = commentData.authorHandle || name.toLowerCase().replace(/\s+/g, '.');
  const nowMysql = formatIstMysqlDatetime();
  const nowIso = createdAtIsoFromDbValue(nowMysql);

  let createdComment: any = null;
  let announcementResult: any = null;

  const pool = getPool();
  await ensureAnnouncementExists(pool, announcementId, postMetadata);

  const { resolveHallwayUserRole, resolveAuthorRoleForPersistence } = await import(
    './hallwayUserRole'
  );
  const emailHint = handle.includes('@') ? handle : undefined;
  const identity = await resolveHallwayUserRole({
    email: emailHint,
    handle,
    name,
  });
  const resolved = identity
    ? { roleDisplay: identity.roleDisplay, source: identity.source }
    : await resolveAuthorRoleForPersistence({
        email: emailHint,
        handle,
        name,
        clientRole: commentData.authorRole,
      });
  const authorRole = resolved.roleDisplay;
  const authorName = identity?.displayName || name;

  // Relative time comes from created_at only (no timestamp_text / author_avatar columns).
  await pool.query(
    `INSERT INTO comments (
      id, announcement_id, author_name, author_handle,
      author_role, content, likes, user_liked, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      commentId,
      announcementId,
      authorName,
      handle,
      authorRole,
      commentData.content.trim(),
      0,
      0,
      nowMysql,
    ]
  );

  await pool.query(
    'UPDATE announcements SET comments_count = (SELECT COUNT(*) FROM comments WHERE announcement_id = ?) WHERE id = ?',
    [announcementId, announcementId]
  );

  announcementResult = await getAnnouncementById(announcementId);
  createdComment = announcementResult?.comments?.find((c: any) => c.id === commentId);

  // Mirror to JSON after MySQL success (not a substitute for hallway_db)
  try {
    const list = getJsonAnnouncements();
    let post = list.find((a) => a.id === announcementId);
    if (!post) {
      post = ensureJsonAnnouncement(announcementId, postMetadata);
    }
    if (!Array.isArray(post.comments)) post.comments = [];

    const jsonComment = createdComment || {
      id: commentId,
      authorName: name,
      authorHandle: handle,
      authorAvatar: '',
      authorRole,
      content: commentData.content.trim(),
      timestamp: '',
      createdAt: nowIso,
      likes: 0,
      userLiked: false,
    };

    if (!post.comments.some((c: any) => c.id === commentId)) {
      post.comments.unshift(jsonComment);
      post.commentsCount = post.comments.length;
      saveJsonAnnouncements(list);
    }
  } catch (err) {
    console.error('JSON sync error in addComment:', err);
  }

  return { comment: createdComment, announcement: announcementResult };
}

/** Project global user* flags for a specific viewer from byUser map. */
export function withViewerReactionFlags(raw: any, userKey?: string | null) {
  const reactions = parseReactions(raw);
  const byUser =
    reactions.byUser && typeof reactions.byUser === 'object' ? reactions.byUser : {};
  reactions.byUser = byUser;
  if (raw?.byUserAt && typeof raw.byUserAt === 'object') {
    reactions.byUserAt = { ...raw.byUserAt };
  }
  if (raw?.byUserRole && typeof raw.byUserRole === 'object') {
    reactions.byUserRole = { ...raw.byUserRole };
  }
  const key = (userKey || '').toLowerCase().trim();
  const mine = key && byUser[key] ? String(byUser[key]) : null;
  for (const k of REACTION_COUNT_KEYS) {
    reactions[userReactionKey(k)] = mine === k;
  }
  return reactions;
}

export type AnnouncementReactionRow = {
  announcement_id: string;
  viewer_key: string;
  author_name: string | null;
  author_role: string | null;
  reaction_type: string;
  created_at: Date | string | null;
  updated_at: Date | string;
};

export async function loadAnnouncementReactionRows(
  announcementId: string,
  pool = getPool()
): Promise<AnnouncementReactionRow[]> {
  try {
    const [rows] = await pool.query<any[]>(
      `SELECT announcement_id, viewer_key, author_name, author_role, reaction_type, created_at, updated_at
       FROM announcement_reactions WHERE announcement_id = ?`,
      [announcementId]
    );
    return Array.isArray(rows) ? rows : [];
  } catch (err: any) {
    // Table may not exist yet on first boot before ensureHallwaySchema.
    console.warn('[loadAnnouncementReactionRows]', err?.message || err);
    return [];
  }
}

/** Merge normalized reaction rows into the in-memory reactions object for the feed UI. */
export function hydrateReactionsFromRows(raw: any, rows: AnnouncementReactionRow[]) {
  const reactions = parseReactions(raw);
  const byUserAt: Record<string, string> = {};
  const byUserRole: Record<string, string> = {};
  const byUserName: Record<string, string> = {};
  if (rows.length > 0) {
    const byUser: Record<string, string> = { ...(reactions.byUser || {}) };
    for (const row of rows) {
      const key = String(row.viewer_key || '')
        .toLowerCase()
        .trim();
      if (!key) continue;
      byUser[key] = String(row.reaction_type || '').trim();
      // NULL created_at = legacy / unknown — do not invent "now" (createdAtIsoFromDbValue does that).
      if (row.created_at != null && row.created_at !== '') {
        const iso = createdAtIsoFromDbValue(row.created_at);
        if (iso) byUserAt[key] = iso;
      }
      if (row.author_role) byUserRole[key] = String(row.author_role);
      if (row.author_name) byUserName[key] = String(row.author_name);
    }
    reactions.byUser = byUser;
    const reconciled = reconcileReactionCountsFromByUser(byUser);
    for (const k of REACTION_COUNT_KEYS) {
      const orphan = Number(reactions[k]) || 0;
      reactions[k] = Math.max(orphan, reconciled[k] || 0);
    }
  }
  reactions.byUserAt = byUserAt;
  reactions.byUserRole = byUserRole;
  reactions.byUserName = byUserName;
  return reactions;
}

async function enrichAnnouncementsEngagementFromDesign(announcements: any[]) {
  if (!announcements.length) return announcements;
  const {
    loadDesignModProfilesBatch,
    pickDesignProfile,
    effectiveEngagementRole,
  } = await import('./hallwayDesignProfile');

  const emails: string[] = [];
  const names: string[] = [];
  for (const post of announcements) {
    for (const c of post.comments || []) {
      const handle = String(c.authorHandle || '').trim().toLowerCase();
      if (handle.includes('@')) emails.push(handle);
      if (c.authorName) names.push(String(c.authorName));
    }
    const rx = post.reactions || {};
    const byUser = rx.byUser && typeof rx.byUser === 'object' ? rx.byUser : {};
    const byUserName =
      rx.byUserName && typeof rx.byUserName === 'object' ? rx.byUserName : {};
    for (const key of Object.keys(byUser)) {
      if (key.includes('@')) emails.push(key);
      const nm = byUserName[key];
      if (nm) names.push(String(nm));
    }
  }

  const lookup = await loadDesignModProfilesBatch({ emails, names });
  const byUserAvatar: Record<string, string> = {};

  for (const post of announcements) {
    for (const c of post.comments || []) {
      const handle = String(c.authorHandle || '').trim().toLowerCase();
      const prof = pickDesignProfile(lookup, {
        email: handle.includes('@') ? handle : undefined,
        handle,
        name: c.authorName,
      });
      if (prof?.avatarUrl) c.authorAvatar = prof.avatarUrl;
      c.authorRole = effectiveEngagementRole(c.authorRole, prof);
      // Same person must look the same on comments + reactions — DesignMod name wins.
      if (prof?.name) c.authorName = prof.name;
    }

    const rx = post.reactions || {};
    if (!rx.byUserAvatar || typeof rx.byUserAvatar !== 'object') {
      rx.byUserAvatar = {};
    }
    const byUser = rx.byUser && typeof rx.byUser === 'object' ? rx.byUser : {};
    const byUserRole =
      rx.byUserRole && typeof rx.byUserRole === 'object' ? rx.byUserRole : {};
    const byUserName =
      rx.byUserName && typeof rx.byUserName === 'object' ? rx.byUserName : {};

    for (const key of Object.keys(byUser)) {
      const nm = byUserName[key];
      const prof = pickDesignProfile(lookup, {
        email: key.includes('@') ? key : undefined,
        handle: key,
        name: nm,
      });
      if (prof?.avatarUrl) {
        rx.byUserAvatar[key] = prof.avatarUrl;
        byUserAvatar[key] = prof.avatarUrl;
      }
      const stored = byUserRole[key];
      const resolved = effectiveEngagementRole(stored, prof);
      if (resolved) byUserRole[key] = resolved;
      if (prof?.name) byUserName[key] = prof.name;
    }
    rx.byUserRole = byUserRole;
    rx.byUserName = byUserName;
    post.reactions = rx;
  }

  return announcements;
}

async function syncAnnouncementReactionRow(
  pool: Pool,
  announcementId: string,
  viewerKey: string,
  reactionType: string | null,
  meta?: { authorName?: string | null }
) {
  const key = String(viewerKey || '')
    .toLowerCase()
    .trim();
  if (!key) return;

  if (!reactionType) {
    await pool.query(
      'DELETE FROM announcement_reactions WHERE announcement_id = ? AND viewer_key = ?',
      [announcementId, key]
    );
    return;
  }

  const { resolveHallwayUserRole, resolveAuthorRoleForPersistence } = await import(
    './hallwayUserRole'
  );
  const clientName = String(meta?.authorName || '').trim();
  const email = key.includes('@') ? key : undefined;
  const identity = await resolveHallwayUserRole({
    email,
    handle: key,
    name: clientName || undefined,
  });
  const resolved = identity
    ? { roleDisplay: identity.roleDisplay, source: identity.source }
    : await resolveAuthorRoleForPersistence({
        email,
        handle: key,
        name: clientName || undefined,
      });
  const authorName = identity?.displayName || clientName || null;
  const nowMysql = formatIstMysqlDatetime();

  await pool.query(
    `INSERT INTO announcement_reactions (
      announcement_id, viewer_key, author_name, author_role, reaction_type, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      author_name = COALESCE(VALUES(author_name), author_name),
      author_role = VALUES(author_role),
      reaction_type = VALUES(reaction_type),
      updated_at = VALUES(updated_at)`,
    [announcementId, key, authorName, resolved.roleDisplay, reactionType, nowMysql, nowMysql]
  );
}

/**
 * WhatsApp-style: one reaction per user — toggle off or replace.
 * Counts + byUser map are shared; user* flags are set for this viewer.
 */
export function applyWhatsAppReaction(raw: any, reactionType: string, userKey?: string | null) {
  const reactions = parseReactions(raw);
  const byUser: Record<string, string> = {
    ...(reactions.byUser && typeof reactions.byUser === 'object' ? reactions.byUser : {}),
  };
  const key = (userKey || 'anonymous').toLowerCase().trim() || 'anonymous';
  const prevType = byUser[key] || null;

  if (prevType === reactionType) {
    delete byUser[key];
  } else {
    byUser[key] = reactionType;
  }

  reactions.byUser = byUser;
  // byUser is source of truth once any named reactor exists (avoids stale clap after switch to fire).
  const reconciled = reconcileReactionCountsFromByUser(byUser);
  for (const k of REACTION_COUNT_KEYS) {
    reactions[k] = reconciled[k] || 0;
  }

  return withViewerReactionFlags(reactions, key);
}

export async function toggleReaction(
  announcementId: string,
  reactionType: string,
  postMetadata?: any,
  userKey?: string | null,
  meta?: { authorName?: string | null }
) {
  const pool = getPool();
  await ensureHallwaySchema();
  await ensureAnnouncementExists(pool, announcementId, postMetadata);

  const [rows] = await pool.query<any[]>('SELECT reactions FROM announcements WHERE id = ?', [
    announcementId,
  ]);
  if (rows.length === 0) {
    throw new Error('Announcement not found in hallway_db');
  }

  const key = String(userKey || '')
    .toLowerCase()
    .trim();
  const prevParsed = parseReactions(rows[0].reactions);
  const prevByUser =
    prevParsed.byUser && typeof prevParsed.byUser === 'object'
      ? (prevParsed.byUser as Record<string, string>)
      : {};
  const prevType = key && prevByUser[key] ? prevByUser[key] : null;

  const updatedReactions = applyWhatsAppReaction(prevParsed, reactionType, userKey);
  const persisted = reactionsForPersistence(updatedReactions);
  await pool.query('UPDATE announcements SET reactions = ? WHERE id = ?', [
    JSON.stringify(persisted),
    announcementId,
  ]);

  const nextType =
    key && updatedReactions.byUser && updatedReactions.byUser[key]
      ? String(updatedReactions.byUser[key])
      : null;

  try {
    if (!nextType) {
      await syncAnnouncementReactionRow(pool, announcementId, key, null);
    } else if (nextType !== prevType || !prevType) {
      await syncAnnouncementReactionRow(pool, announcementId, key, nextType, meta);
    }
  } catch (err) {
    console.error('announcement_reactions sync error in toggleReaction:', err);
  }

  const reactionRows = await loadAnnouncementReactionRows(announcementId, pool);
  let hydrated = hydrateReactionsFromRows(persisted, reactionRows);

  // Attach DesignMod name/avatar the same way feed reads do (parity with comments).
  try {
    const [enriched] = await enrichAnnouncementsEngagementFromDesign([
      { reactions: hydrated, comments: [] },
    ]);
    if (enriched?.reactions) hydrated = enriched.reactions;
  } catch (err) {
    console.warn('[toggleReaction] design enrich failed:', err);
  }

  // Mirror to JSON after MySQL success
  try {
    const list = getJsonAnnouncements();
    let post = list.find((a) => a.id === announcementId);
    if (!post) {
      post = ensureJsonAnnouncement(announcementId, postMetadata);
    }
    post.reactions = persisted;
    saveJsonAnnouncements(list);
  } catch (err) {
    console.error('JSON sync error in toggleReaction:', err);
  }

  return withViewerReactionFlags(hydrated, userKey);
}

export async function toggleCommentLike(announcementId: string, commentId: string) {
  try {
    const pool = getPool();
    const [rows] = await pool.query<any[]>('SELECT likes, user_liked FROM comments WHERE id = ?', [commentId]);
    if (rows.length > 0) {
      const userLiked = !rows[0].user_liked;
      const likes = Math.max(0, (rows[0].likes || 0) + (userLiked ? 1 : -1));

      await pool.query('UPDATE comments SET likes = ?, user_liked = ? WHERE id = ?', [
        likes,
        userLiked ? 1 : 0,
        commentId,
      ]);

      const [updated] = await pool.query<any[]>('SELECT * FROM comments WHERE id = ?', [commentId]);
      const c = updated[0];

      return mapCommentRow(c);
    }
  } catch (err: any) {
    console.error('MySQL error in toggleCommentLike:', err?.message || err);
  }

  // Fallback: Toggle in JSON
  const list = getJsonAnnouncements();
  const post = list.find((a) => a.id === announcementId);
  if (!post || !Array.isArray(post.comments)) return null;
  const comm = post.comments.find((c: any) => c.id === commentId);
  if (!comm) return null;

  const userLiked = !comm.userLiked;
  comm.likes = Math.max(0, (comm.likes || 0) + (userLiked ? 1 : -1));
  comm.userLiked = userLiked;

  saveJsonAnnouncements(list);
  return comm;
}

export async function deleteAnnouncement(id: string): Promise<boolean> {
  let deletedFromMysql = false;
  try {
    const pool = getPool();
    await pool.query('DELETE FROM comments WHERE announcement_id = ?', [id]);
    const [res] = await pool.query<any>('DELETE FROM announcements WHERE id = ?', [id]);
    deletedFromMysql = res?.affectedRows > 0;
  } catch (err: any) {
    console.error('MySQL error in deleteAnnouncement:', err?.message || err);
  }

  // Also remove from persistent JSON storage
  try {
    const list = getJsonAnnouncements();
    const filtered = list.filter((a) => a.id !== id);
    if (filtered.length !== list.length) {
      saveJsonAnnouncements(filtered);
      return true;
    }
  } catch (err) {
    console.error('JSON sync error in deleteAnnouncement:', err);
  }

  return deletedFromMysql;
}

export async function deleteComment(announcementId: string, commentId: string): Promise<boolean> {
  let deletedFromMysql = false;
  try {
    const pool = getPool();
    const [res] = await pool.query<any>('DELETE FROM comments WHERE id = ? AND announcement_id = ?', [
      commentId,
      announcementId,
    ]);
    deletedFromMysql = res?.affectedRows > 0;
    if (deletedFromMysql) {
      await pool.query(
        'UPDATE announcements SET comments_count = (SELECT COUNT(*) FROM comments WHERE announcement_id = ?) WHERE id = ?',
        [announcementId, announcementId]
      );
    }
  } catch (err: any) {
    console.error('MySQL error in deleteComment:', err?.message || err);
  }

  // Also remove from persistent JSON storage
  try {
    const list = getJsonAnnouncements();
    const post = list.find((a) => a.id === announcementId);
    if (post && Array.isArray(post.comments)) {
      const initialLen = post.comments.length;
      post.comments = post.comments.filter((c: any) => c.id !== commentId);
      post.commentsCount = post.comments.length;
      if (post.comments.length !== initialLen) {
        saveJsonAnnouncements(list);
        return true;
      }
    }
  } catch (err) {
    console.error('JSON sync error in deleteComment:', err);
  }

  return deletedFromMysql;
}

// ==========================================
// Company-wide Active Campaign (shared for all members)
// ==========================================

export type HallwayActiveCampaign = {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  buttonLink: string;
  startsAt: string;
  endsAt: string;
  audience: string;
  sortOrder: number;
  isActive: boolean;
};

/** Old demo seed row — remove if still present. */
function isLegacySeedCampaign(row: { title?: string; id?: string }): boolean {
  const title = String(row.title || '').trim();
  const id = String(row.id || '').trim();
  return (
    title === 'Indiranagar Launch Boost' ||
    id === 'camp-company-active'
  );
}

function formatDateColumn(raw: unknown): string {
  if (!raw) return '';
  if (raw instanceof Date) {
    return raw.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function rowToCampaign(row: any): HallwayActiveCampaign {
  return {
    id: row.id,
    title: row.title || '',
    subtitle: row.subtitle || '',
    imageUrl: row.image_url || '',
    buttonLink: row.button_link || '',
    startsAt: formatDateColumn(row.starts_at),
    endsAt: formatDateColumn(row.ends_at),
    audience: row.audience || 'All hubs',
    sortOrder: Number(row.sort_order) || 0,
    isActive: Boolean(row.is_active),
  };
}

async function purgeLegacySeedCampaigns(pool: ReturnType<typeof getPool>): Promise<void> {
  const [existing] = await pool.query<any[]>('SELECT * FROM active_campaign');
  for (const row of existing) {
    if (isLegacySeedCampaign(row)) {
      await pool.query('DELETE FROM active_campaign WHERE id = ?', [row.id]);
    }
  }
}

function campaignMaxTotal(): number {
  const n = Number(process.env.CAMPAIGN_MAX_TOTAL);
  return Number.isFinite(n) && n > 0 ? n : 100;
}

function campaignMaxLive(): number {
  const n = Number(process.env.CAMPAIGN_MAX_LIVE);
  return Number.isFinite(n) && n > 0 ? n : 25;
}

export async function listAllCampaigns(): Promise<HallwayActiveCampaign[]> {
  const pool = getPool();
  await ensureHallwaySchema();
  await purgeLegacySeedCampaigns(pool);
  const [rows] = await pool.query<any[]>(
    `SELECT * FROM active_campaign ORDER BY sort_order DESC, updated_at DESC, created_at DESC`
  );
  return rows.map(rowToCampaign);
}

export async function getCampaignById(id: string): Promise<HallwayActiveCampaign | null> {
  const pool = getPool();
  await ensureHallwaySchema();
  const [rows] = await pool.query<any[]>('SELECT * FROM active_campaign WHERE id = ? LIMIT 1', [
    id,
  ]);
  if (!rows.length) return null;
  return rowToCampaign(rows[0]);
}

export type CreateCampaignInput = {
  title: string;
  subtitle?: string;
  imageUrl: string;
  buttonLink?: string;
  startsAt?: string;
  endsAt?: string;
  audience?: string;
  isActive?: boolean;
  sortOrder?: number;
};

export async function createCampaign(data: CreateCampaignInput): Promise<HallwayActiveCampaign> {
  const pool = getPool();
  await ensureHallwaySchema();
  const title = String(data.title || '').trim();
  if (!title) throw new Error('Campaign title is required');
  const imageUrl = String(data.imageUrl || '').trim();
  if (!imageUrl) throw new Error('Campaign image is required');

  const [countRows] = await pool.query<any[]>('SELECT COUNT(*) AS n FROM active_campaign');
  const total = Number(countRows[0]?.n) || 0;
  if (total >= campaignMaxTotal()) {
    throw new Error(`Campaign limit reached (max ${campaignMaxTotal()})`);
  }

  const isActive = data.isActive !== false;
  if (isActive) {
    const [liveRows] = await pool.query<any[]>(
      'SELECT COUNT(*) AS n FROM active_campaign WHERE is_active = 1'
    );
    if ((Number(liveRows[0]?.n) || 0) >= campaignMaxLive()) {
      throw new Error(`Too many live campaigns (max ${campaignMaxLive()})`);
    }
  }

  const id = `camp-${randomUUID()}`;
  const { validateHttpsButtonLink, normalizeCampaignAudience } = await import(
    './campaignSchedule'
  );
  const buttonLink = data.buttonLink ? validateHttpsButtonLink(data.buttonLink) : '';
  const audience = normalizeCampaignAudience(data.audience);
  const startsAt = formatDateColumn(data.startsAt);
  const endsAt = formatDateColumn(data.endsAt);

  await pool.query(
    `INSERT INTO active_campaign (
      id, title, subtitle, image_url, button_link, starts_at, ends_at, audience, sort_order, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      title.slice(0, 512),
      String(data.subtitle || '').trim().slice(0, 512),
      imageUrl.slice(0, 2048),
      buttonLink ? buttonLink.slice(0, 1024) : null,
      startsAt || null,
      endsAt || null,
      audience,
      Number(data.sortOrder) || 0,
      isActive ? 1 : 0,
    ]
  );

  const created = await getCampaignById(id);
  if (!created) throw new Error('Failed to create campaign');
  return created;
}

export type UpdateCampaignInput = Partial<{
  title: string;
  subtitle: string;
  imageUrl: string;
  buttonLink: string | null;
  startsAt: string | null;
  endsAt: string | null;
  audience: string;
  isActive: boolean;
  sortOrder: number;
}>;

export async function updateCampaign(
  id: string,
  data: UpdateCampaignInput
): Promise<HallwayActiveCampaign | null> {
  const pool = getPool();
  await ensureHallwaySchema();
  const current = await getCampaignById(id);
  if (!current) return null;

  if (data.isActive === true && !current.isActive) {
    const [liveRows] = await pool.query<any[]>(
      'SELECT COUNT(*) AS n FROM active_campaign WHERE is_active = 1'
    );
    if ((Number(liveRows[0]?.n) || 0) >= campaignMaxLive()) {
      throw new Error(`Too many live campaigns (max ${campaignMaxLive()})`);
    }
  }

  const { validateHttpsButtonLink, normalizeCampaignAudience } = await import(
    './campaignSchedule'
  );

  const title =
    data.title !== undefined ? String(data.title).trim().slice(0, 512) : current.title;
  if (!title) throw new Error('Campaign title is required');

  let buttonLink = current.buttonLink;
  if (data.buttonLink !== undefined) {
    const raw = data.buttonLink;
    buttonLink = raw ? validateHttpsButtonLink(raw) : '';
  }

  const imageUrl =
    data.imageUrl !== undefined ? String(data.imageUrl).trim().slice(0, 2048) : current.imageUrl;
  const subtitle =
    data.subtitle !== undefined
      ? String(data.subtitle).trim().slice(0, 512)
      : current.subtitle;
  const audience =
    data.audience !== undefined
      ? normalizeCampaignAudience(data.audience)
      : normalizeCampaignAudience(current.audience);
  const startsAt =
    data.startsAt !== undefined ? formatDateColumn(data.startsAt) : current.startsAt;
  const endsAt = data.endsAt !== undefined ? formatDateColumn(data.endsAt) : current.endsAt;
  const sortOrder =
    data.sortOrder !== undefined ? Number(data.sortOrder) || 0 : current.sortOrder;
  const isActive = data.isActive !== undefined ? data.isActive : current.isActive;

  await pool.query(
    `UPDATE active_campaign SET
      title = ?,
      subtitle = ?,
      image_url = ?,
      button_link = ?,
      starts_at = ?,
      ends_at = ?,
      audience = ?,
      sort_order = ?,
      is_active = ?
    WHERE id = ?`,
    [
      title,
      subtitle,
      imageUrl || null,
      buttonLink || null,
      startsAt || null,
      endsAt || null,
      audience,
      sortOrder,
      isActive ? 1 : 0,
      id,
    ]
  );

  return getCampaignById(id);
}

export async function deleteCampaign(id: string): Promise<boolean> {
  const pool = getPool();
  await ensureHallwaySchema();
  const [result] = await pool.query('DELETE FROM active_campaign WHERE id = ?', [id]);
  const header = result as { affectedRows?: number };
  return (header?.affectedRows ?? 0) > 0;
}