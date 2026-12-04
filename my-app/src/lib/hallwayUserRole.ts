/**
 * Authoritative job-role lookup from CRM.users / CRM.designer / DesignMod.users.
 * Exact email / username / name only — no fuzzy LIKE (same rules as portal resolve).
 */
import { getPool } from './db';
import { formatJobRole, isGenericAuthorRole } from './hallwayAuthorRole';
import { normalizeDesignProfileImageUrl } from './hallwayDesignProfile';
import { isDesignRole, isSuperAdmin } from './permissions';

export type HallwayUserRoleSource =
  | 'crm_users'
  | 'crm_designer'
  | 'designmod_users'
  | 'client'
  | 'fallback';

export type HallwayUserRoleResult = {
  roleRaw: string;
  roleDisplay: string;
  source: HallwayUserRoleSource;
  /** DesignMod.users.profileImage when available (not stored in hallway_db). */
  avatarUrl?: string;
  displayName?: string;
};

function normRole(role?: string | null): string {
  return String(role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

function isSalesFamilyRole(role?: string | null): boolean {
  const r = normRole(role);
  if (!r) return false;
  return (
    r.includes('PRESALES') ||
    r.includes('SALES') ||
    r === 'CRM_ADMIN' ||
    r === 'SALES_ADMIN'
  );
}

export const GENERIC_AUTHOR_ROLES_FOR_BACKFILL = [
  'Hub',
  'Team member',
  'Team Member',
  'Hub member',
  'CRM Lead',
  'User',
  'member',
] as const;

function displayFromRaw(roleRaw: string): string {
  return formatJobRole(roleRaw) || roleRaw.replace(/_/g, ' ').trim() || 'Team member';
}

async function queryDesignModUser(
  pool: ReturnType<typeof getPool>,
  designDb: string,
  keys: { email: string; name: string }
): Promise<HallwayUserRoleResult | null> {
  if (!keys.email && !keys.name) return null;
  const baseSql = `
    SELECT id, email, name, role
    FROM ${designDb}.users
    WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
       OR (? <> '' AND LOWER(TRIM(name)) = ?)
    LIMIT 3
  `;
  const params = [keys.email, keys.email, keys.name, keys.name];

  let rows: any[] = [];
  for (const imageCol of ['profileImage', 'profile_image'] as const) {
    try {
      const [result]: any = await pool.query(
        `
        SELECT id, email, name, role, ${imageCol} AS profile_image
        FROM ${designDb}.users
        WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
           OR (? <> '' AND LOWER(TRIM(name)) = ?)
        LIMIT 3
        `,
        params
      );
      rows = Array.isArray(result) ? result : [];
      break;
    } catch {
      try {
        const [result]: any = await pool.query(baseSql, params);
        rows = Array.isArray(result) ? result : [];
        break;
      } catch {
        return null;
      }
    }
  }

  if (!rows.length) return null;
  const u = rows[0];
  const role = normRole(u.role) || 'DESIGNER';
  const avatarUrl = normalizeDesignProfileImageUrl(u.profile_image ?? u.profileImage);
  return {
    roleRaw: role,
    roleDisplay: displayFromRaw(role),
    source: 'designmod_users',
    avatarUrl: avatarUrl || undefined,
    displayName: String(u.name || '').trim() || undefined,
  };
}

/**
 * Resolve display role from identity tables.
 * Prefer email (or handle that looks like email), then username/local-part, then exact name.
 */
export async function resolveHallwayUserRole(input: {
  email?: string | null;
  username?: string | null;
  name?: string | null;
  handle?: string | null;
}): Promise<HallwayUserRoleResult | null> {
  const handle = String(input.handle || '')
    .trim()
    .toLowerCase();
  let email = String(input.email || '')
    .trim()
    .toLowerCase();
  if (!email && handle.includes('@')) email = handle;

  let username = String(input.username || '')
    .trim()
    .toLowerCase();
  if (!username && handle && !handle.includes('@')) username = handle;

  const name = String(input.name || '')
    .trim()
    .toLowerCase();
  const local = email.includes('@') ? email.split('@')[0] : email || username;

  if (!email && !username && !name) return null;

  try {
    const pool = getPool();
    const crmDb = process.env.CRM_DB_NAME || 'CRM';
    const designDb = process.env.DESIGN_DB_NAME || 'DesignMod';

    // Design module identities (role + profileImage) take precedence when present.
    const designHit = await queryDesignModUser(pool, designDb, { email, name });
    if (designHit) {
      return designHit;
    }

    const [crmUsers]: any = await pool.query(
      `
      SELECT id, email, username, full_name, role
      FROM ${crmDb}.users
      WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
         OR (? <> '' AND LOWER(TRIM(username)) = ?)
         OR (? <> '' AND LOWER(TRIM(username)) = ?)
         OR (? <> '' AND LOWER(TRIM(full_name)) = ?)
      LIMIT 5
      `,
      [email, email, username, username, local, local, name, name]
    );

    for (const u of Array.isArray(crmUsers) ? crmUsers : []) {
      const role = normRole(u.role);
      if (!role) continue;
      if (
        isSalesFamilyRole(role) ||
        isDesignRole(role) ||
        isSuperAdmin({ role, email: u.email, name: u.full_name })
      ) {
        return {
          roleRaw: role,
          roleDisplay: displayFromRaw(role),
          source: 'crm_users',
          displayName: String(u.full_name || '').trim() || undefined,
        };
      }
    }

    if (email || name) {
      const [designers]: any = await pool.query(
        `
        SELECT id, name, email
        FROM ${crmDb}.designer
        WHERE (? <> '' AND LOWER(TRIM(email)) = ?)
           OR (? <> '' AND LOWER(TRIM(name)) = ?)
        LIMIT 3
        `,
        [email, email, name, name]
      );
      if (Array.isArray(designers) && designers.length > 0) {
        return {
          roleRaw: 'DESIGNER',
          roleDisplay: 'Designer',
          source: 'crm_designer',
        };
      }
    }

    if (Array.isArray(crmUsers) && crmUsers.length > 0) {
      const role = normRole(crmUsers[0].role) || 'SALES_EXECUTIVE';
      return {
        roleRaw: role,
        roleDisplay: displayFromRaw(role),
        source: 'crm_users',
        displayName: String(crmUsers[0].full_name || '').trim() || undefined,
      };
    }
  } catch (err) {
    console.warn('[resolveHallwayUserRole] failed:', err);
  }

  return null;
}

/**
 * Pick author_role for persistence: DB identity wins over generic client values.
 */
export async function resolveAuthorRoleForPersistence(input: {
  email?: string | null;
  username?: string | null;
  name?: string | null;
  handle?: string | null;
  clientRole?: string | null;
  fallback?: string;
}): Promise<{ roleDisplay: string; source: HallwayUserRoleSource }> {
  const fallback = input.fallback || 'Team member';
  const fromDb = await resolveHallwayUserRole(input);
  if (fromDb?.roleDisplay) {
    return { roleDisplay: fromDb.roleDisplay, source: fromDb.source };
  }

  const client = String(input.clientRole || '').trim();
  if (client && !isGenericAuthorRole(client)) {
    return {
      roleDisplay: formatJobRole(client) || client,
      source: 'client',
    };
  }

  return { roleDisplay: fallback, source: 'fallback' };
}

export { isGenericAuthorRole, formatJobRole };
