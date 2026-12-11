import 'server-only';

import { ensureCrmDualModuleSchema, getPool } from './db';
import {
  loginKeysFromIdentifier,
  lookupCrmUserByLoginIdentifier,
  pickCrmLoginUserRow,
  type CrmLoginUserRow,
} from './hallwayCrmLoginEligibility';
import {
  computeDualGranted,
  defaultHomeFeedFromCrmColumn,
  type DesignUserForDual,
} from './hallwayDualModulePolicy';
import type { HallwayHomeFeedSource } from './hallwayHomeFeed';

export type { HallwayHomeFeedSource };

export type DualModuleIdentity = {
  canonicalEmail: string;
  crmUsername: string;
  crmLoginIdentifiers: string[];
  /** Data-driven dual grant (CRM flag + admin roles + matching emails). */
  dualGranted: boolean;
  /** @deprecated Use dualGranted */
  dualModuleLeader: boolean;
  hasDesignAccount: boolean;
  designUser: DesignUserForDual | null;
  defaultHomeFeed: HallwayHomeFeedSource;
  crmUser: CrmLoginUserRow | null;
};

function normEmail(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase();
}

function hubEmailFromLocal(local: string): string {
  const part = String(local || '')
    .trim()
    .toLowerCase();
  if (!part || part.includes('@')) return part;
  return `${part}@hubinterior.com`;
}

export async function getDesignUserByEmail(
  email: string
): Promise<DesignUserForDual | null> {
  const emailValue = normEmail(email);
  if (!emailValue || !emailValue.includes('@')) return null;
  try {
    const pool = getPool();
    const designDb = process.env.DESIGN_DB_NAME || 'DesignMod';
    const [rows]: any = await pool.query(
      `SELECT id, email, role FROM ${designDb}.users WHERE LOWER(TRIM(email)) = ? LIMIT 1`,
      [emailValue]
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return null;
    return {
      id: row.id,
      email: String(row.email || emailValue),
      role: String(row.role || ''),
    };
  } catch {
    return null;
  }
}

function uniqueIdentifiers(ids: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const t = String(id || '').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/**
 * Resolve canonical email + dual-module flags for Hallway login (server-side only).
 */
export async function resolveDualModuleIdentity(
  identifier: string
): Promise<DualModuleIdentity> {
  await ensureCrmDualModuleSchema();

  const keys = loginKeysFromIdentifier(identifier);
  const crmRows = await lookupCrmUserByLoginIdentifier(identifier);
  const crmUser = pickCrmLoginUserRow(crmRows, identifier);

  let canonicalEmail = normEmail(crmUser?.email);
  if (!canonicalEmail) {
    canonicalEmail = keys.email || hubEmailFromLocal(keys.local || keys.username);
  }

  const designUser = await getDesignUserByEmail(canonicalEmail);
  const hasDesignAccount = designUser != null;

  const dualGranted = computeDualGranted({
    crmUser,
    designUser,
    canonicalEmail,
  });

  const defaultHomeFeed = dualGranted
    ? defaultHomeFeedFromCrmColumn(crmUser?.hallway_dual_home_default)
    : 'crm';

  const crmLoginIdentifiers = uniqueIdentifiers([
    identifier,
    crmUser?.username,
    crmUser?.email,
    keys.username,
    keys.email,
    keys.local,
  ]);

  return {
    canonicalEmail,
    crmUsername: String(crmUser?.username || keys.local || keys.username || '').trim(),
    crmLoginIdentifiers,
    dualGranted,
    dualModuleLeader: dualGranted,
    hasDesignAccount,
    designUser,
    defaultHomeFeed,
    crmUser,
  };
}