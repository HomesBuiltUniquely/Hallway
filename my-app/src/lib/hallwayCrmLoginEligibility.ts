import { getPool } from './db';

function isHallwayDualModuleFlag(raw: unknown): boolean {
  if (raw === null || raw === undefined) return false;
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
    return raw.length > 0 && raw[0] !== 0;
  }
  if (raw instanceof Uint8Array) return raw.length > 0 && raw[0] !== 0;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  const s = String(raw).trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
}

export type CrmLoginUserRow = {
  id: number;
  email: string;
  username: string;
  full_name: string;
  role: string;
  active: unknown;
  hallway_dual_module?: unknown;
  hallway_dual_home_default?: string | null;
};

/** CRM.users.active — inactive only on explicit false/0. */
export function parseCrmUsersActive(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  // MySQL bit(1) often arrives as Buffer([0]) / Buffer([1]) from mysql2.
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
    return raw.length > 0 && raw[0] !== 0;
  }
  if (raw instanceof Uint8Array) {
    return raw.length > 0 && raw[0] !== 0;
  }
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  const s = String(raw).trim().toLowerCase();
  if (s === '0' || s === 'false' || s === 'no' || s === 'inactive') return false;
  return true;
}

export function loginKeysFromIdentifier(identifier: string): {
  email: string;
  username: string;
  local: string;
  name: string;
} {
  const trimmed = String(identifier || '').trim();
  const lower = trimmed.toLowerCase();
  const email = lower.includes('@') ? lower : '';
  const username = email ? email.split('@')[0] : lower;
  const local = email ? email.split('@')[0] : lower;
  const name = email ? '' : lower;
  return { email, username, local, name };
}

/**
 * When multiple CRM.users rows match the same login identifier:
 * - all inactive → block
 * - any active → do not block on inactive (auth may still fail)
 */
export function resolveInactiveFromMatches(rows: CrmLoginUserRow[]): {
  blocked: boolean;
  userId?: number;
} {
  if (!rows.length) return { blocked: false };
  if (rows.length === 1) {
    const row = rows[0];
    if (!parseCrmUsersActive(row.active)) {
      return { blocked: true, userId: Number(row.id) || undefined };
    }
    return { blocked: false };
  }
  const allInactive = rows.every((r) => !parseCrmUsersActive(r.active));
  if (allInactive) {
    return { blocked: true, userId: Number(rows[0].id) || undefined };
  }
  return { blocked: false };
}

function normEmailLocal(email?: string | null): string {
  return String(email || '')
    .trim()
    .toLowerCase();
}

/**
 * When LIMIT 5 returns multiple CRM.users rows, prefer active + dual grant + exact email.
 */
export function pickCrmLoginUserRow(
  rows: CrmLoginUserRow[],
  identifier: string
): CrmLoginUserRow | null {
  if (!rows.length) return null;
  if (rows.length === 1) return rows[0];
  const keys = loginKeysFromIdentifier(identifier);
  const score = (row: CrmLoginUserRow) => {
    let s = 0;
    if (parseCrmUsersActive(row.active)) s += 100;
    if (isHallwayDualModuleFlag(row.hallway_dual_module)) s += 50;
    const rowEmail = normEmailLocal(row.email);
    if (keys.email && rowEmail === keys.email) s += 30;
    const rowUser = String(row.username || '')
      .trim()
      .toLowerCase();
    if (keys.username && rowUser === keys.username) s += 15;
    if (keys.local && rowUser === keys.local) s += 10;
    return s;
  };
  return [...rows].sort((a, b) => score(b) - score(a))[0];
}

export async function lookupCrmUserByLoginIdentifier(
  identifier: string
): Promise<CrmLoginUserRow[]> {
  const keys = loginKeysFromIdentifier(identifier);
  if (!keys.email && !keys.username && !keys.name) return [];

  try {
    const pool = getPool();
    const crmDb = process.env.CRM_DB_NAME || 'CRM';
    const [rows]: any = await pool.query(
      `
      SELECT id, email, username, full_name, role, CAST(active AS UNSIGNED) AS active,
             hallway_dual_module, hallway_dual_home_default
      FROM ${crmDb}.users
      WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
         OR (? <> '' AND LOWER(TRIM(username)) = ?)
         OR (? <> '' AND LOWER(TRIM(username)) = ?)
         OR (? <> '' AND LOWER(TRIM(full_name)) = ?)
      ORDER BY hallway_dual_module DESC, active DESC
      LIMIT 5
      `,
      [
        keys.email,
        keys.email,
        keys.username,
        keys.username,
        keys.local,
        keys.local,
        keys.name,
        keys.name,
      ]
    );
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.warn('[lookupCrmUserByLoginIdentifier]', err);
    return [];
  }
}

export async function isCrmLoginBlockedByInactive(
  identifier: string
): Promise<{ blocked: boolean; userId?: number }> {
  const rows = await lookupCrmUserByLoginIdentifier(identifier);
  return resolveInactiveFromMatches(rows);
}