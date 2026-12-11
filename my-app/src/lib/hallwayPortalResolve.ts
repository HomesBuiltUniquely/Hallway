import { getPool } from './db';
import {
  loginKeysFromIdentifier,
  pickCrmLoginUserRow,
  type CrmLoginUserRow,
} from './hallwayCrmLoginEligibility';
import { resolveDualModuleIdentity } from './hallwayLinkedIdentity';
import { isDesignRole, isSuperAdmin } from './permissions';

export type HallwayPortal = 'crm' | 'design';

export type HallwayIdentityClass = {
  portal: HallwayPortal;
  department: 'Sales' | 'Design';
  role: string;
  source: 'crm_users' | 'crm_designer' | 'designmod_users' | 'hint';
  accessMode?: 'dual' | 'single';
  dualModuleAccess?: boolean;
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

/**
 * Resolve Hallway app-switcher portal from CRM / Design identity tables.
 *
 * CRITICAL: never use loose LIKE '%name%' against designer roster —
 * "Uma" matched "Kumar*", "Meghana" matched "Meghana HP" (different person)
 * and wrongly forced Design portal + Design switcher for sales/presales.
 */
export async function resolveHallwayIdentity(input: {
  email?: string | null;
  username?: string | null;
  name?: string | null;
  roleHint?: string | null;
}): Promise<HallwayIdentityClass | null> {
  const email = String(input.email || '')
    .trim()
    .toLowerCase();
  const username = String(input.username || '')
    .trim()
    .toLowerCase();
  const name = String(input.name || '')
    .trim()
    .toLowerCase();
  const local = email.includes('@') ? email.split('@')[0] : email || username;

  if (!email && !username && !name) return null;

  const lookupKey = email || username || name;
  try {
    const dual = await resolveDualModuleIdentity(lookupKey);
    if (dual.dualGranted) {
      const role = normRole(dual.crmUser?.role) || 'ADMIN';
      return {
        portal: 'crm',
        department: 'Sales',
        role,
        source: 'crm_users',
        accessMode: 'dual',
        dualModuleAccess: true,
      };
    }
  } catch {
    /* dual lookup optional */
  }

  const hint = normRole(input.roleHint);
  if (hint && isSalesFamilyRole(hint)) {
    return { portal: 'crm', department: 'Sales', role: hint, source: 'hint' };
  }
  if (hint && isDesignRole(hint) && !isSalesFamilyRole(hint)) {
    return { portal: 'design', department: 'Design', role: hint, source: 'hint' };
  }

  try {
    const pool = getPool();
    const crmDb = process.env.CRM_DB_NAME || 'CRM';
    const designDb = process.env.DESIGN_DB_NAME || 'DesignMod';

    // 1) DesignMod exact email — designers who login via Design Module must stay Design
    //    even when a similarly named CRM sales user exists.
    if (email) {
      try {
        const [designByEmail]: any = await pool.query(
          `
          SELECT id, email, name, role
          FROM ${designDb}.users
          WHERE LOWER(TRIM(email)) = ?
          LIMIT 1
          `,
          [email]
        );
        if (Array.isArray(designByEmail) && designByEmail.length > 0) {
          const role = normRole(designByEmail[0].role) || 'DESIGNER';
          if (!isSalesFamilyRole(role)) {
            return { portal: 'design', department: 'Design', role, source: 'designmod_users' };
          }
        }
      } catch {
        /* DesignMod optional */
      }
    }

    // 2) Exact CRM user match — prefer active + dual-grant row when duplicates exist (e.g. Dorothy).
    const lookupKeys = loginKeysFromIdentifier(lookupKey);
    const [crmUsersRaw]: any = await pool.query(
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
        lookupKeys.email,
        lookupKeys.email,
        lookupKeys.username,
        lookupKeys.username,
        lookupKeys.local,
        lookupKeys.local,
        lookupKeys.name,
        lookupKeys.name,
      ]
    );
    const crmUsers: CrmLoginUserRow[] = Array.isArray(crmUsersRaw) ? crmUsersRaw : [];
    const crmPreferred = pickCrmLoginUserRow(crmUsers, lookupKey);
    const crmIterate = crmPreferred
      ? [crmPreferred, ...crmUsers.filter((u) => u.id !== crmPreferred.id)]
      : crmUsers;

    for (const u of crmIterate) {
      const role = normRole(u.role);
      if (isSalesFamilyRole(role)) {
        return { portal: 'crm', department: 'Sales', role, source: 'crm_users' };
      }
      if (isDesignRole(role)) {
        return { portal: 'design', department: 'Design', role: role || 'DESIGNER', source: 'crm_users' };
      }
      if (isSuperAdmin({ role, email: u.email, name: u.full_name })) {
        return { portal: 'crm', department: 'Sales', role: role || 'ADMIN', source: 'crm_users' };
      }
    }

    // 3) Exact designer roster match (email or exact name) — no LIKE wildcards.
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
          portal: 'design',
          department: 'Design',
          role: hint && isDesignRole(hint) ? hint : 'DESIGNER',
          source: 'crm_designer',
        };
      }
    }

    // 4) DesignMod users — exact name fallback (email already checked above).
    if (name) {
      try {
        const [designUsers]: any = await pool.query(
          `
          SELECT id, email, name, role
          FROM ${designDb}.users
          WHERE LOWER(TRIM(name)) = ?
          LIMIT 3
          `,
          [name]
        );
        if (Array.isArray(designUsers) && designUsers.length > 0) {
          const role = normRole(designUsers[0].role) || 'DESIGNER';
          if (isSalesFamilyRole(role)) {
            return { portal: 'crm', department: 'Sales', role, source: 'designmod_users' };
          }
          return { portal: 'design', department: 'Design', role, source: 'designmod_users' };
        }
      } catch {
        /* DesignMod optional */
      }
    }

    if (crmUsers.length > 0) {
      const fallback = crmPreferred ?? crmUsers[0];
      const role = normRole(fallback.role) || 'SALES_EXECUTIVE';
      if (isDesignRole(role) && !isSalesFamilyRole(role)) {
        return { portal: 'design', department: 'Design', role, source: 'crm_users' };
      }
      return { portal: 'crm', department: 'Sales', role, source: 'crm_users' };
    }
  } catch (err) {
    console.warn('[resolveHallwayIdentity] failed:', err);
  }

  if (hint && isSalesFamilyRole(hint)) {
    return { portal: 'crm', department: 'Sales', role: hint, source: 'hint' };
  }
  if (hint && isDesignRole(hint)) {
    return { portal: 'design', department: 'Design', role: hint, source: 'hint' };
  }
  if (hint) {
    return { portal: 'crm', department: 'Sales', role: hint, source: 'hint' };
  }
  return null;
}
