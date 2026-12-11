import { parseCrmUsersActive, type CrmLoginUserRow } from './hallwayCrmLoginEligibility';
import type { HallwayHomeFeedSource } from './hallwayHomeFeed';

export type DesignUserForDual = {
  id: number | string;
  email: string;
  role: string;
};

function normRole(role?: string | null): string {
  return String(role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

export function parseHallwayDualModuleFlag(raw: unknown): boolean {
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

/** CRM roles allowed for explicit dual-module grant. */
export function isCrmAdminRoleForDual(role?: string | null): boolean {
  const r = normRole(role);
  if (!r) return false;
  return (
    r === 'SUPER_ADMIN' ||
    r === 'ADMIN' ||
    r === 'SALES_ADMIN' ||
    r === 'CRM_ADMIN'
  );
}

/** DesignMod dual grant requires ADMIN (admin-class on Design). */
export function isDesignAdminRoleForDual(role?: string | null): boolean {
  return normRole(role) === 'ADMIN';
}

export function defaultHomeFeedFromCrmColumn(
  raw?: string | null
): HallwayHomeFeedSource {
  const v = String(raw || '')
    .trim()
    .toLowerCase();
  if (v === 'design') return 'design';
  return 'crm';
}

export function computeDualGranted(input: {
  crmUser: CrmLoginUserRow | null;
  designUser: DesignUserForDual | null;
  canonicalEmail: string;
}): boolean {
  const { crmUser, designUser, canonicalEmail } = input;
  if (!crmUser || !designUser) return false;
  if (!parseCrmUsersActive(crmUser.active)) return false;
  if (!isCrmAdminRoleForDual(crmUser.role)) return false;
  if (!parseHallwayDualModuleFlag(crmUser.hallway_dual_module)) return false;
  if (!isDesignAdminRoleForDual(designUser.role)) return false;
  const crmEmail = String(crmUser.email || '')
    .trim()
    .toLowerCase();
  const designEmail = String(designUser.email || '')
    .trim()
    .toLowerCase();
  const canon = String(canonicalEmail || '')
    .trim()
    .toLowerCase();
  if (!crmEmail || !designEmail || crmEmail !== designEmail) return false;
  if (canon && canon !== crmEmail) return false;
  return true;
}

export function passwordPairInSync(crmOk: boolean, designOk: boolean): boolean {
  return crmOk && designOk;
}