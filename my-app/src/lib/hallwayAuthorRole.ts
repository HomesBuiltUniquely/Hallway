import { formatPersonName } from './hallwayDisplay';
import type { HallwayPerson } from '../types/hallway';

const GENERIC_ROLE_KEYS = new Set([
  '',
  'hub',
  'team',
  'member',
  'team member',
  'hub member',
  'user',
  'crm lead',
  'crm_lead',
]);

/** Human-readable job title (Sales Executive, Design Manager, …). */
export function formatJobRole(role?: string | null): string {
  const r = String(role || '').trim();
  if (!r || GENERIC_ROLE_KEYS.has(r.toLowerCase())) return '';

  if (/sales[_\s-]?manager/i.test(r) || r.toUpperCase() === 'SALES_MANAGER') {
    return 'Sales Manager';
  }
  if (/sales[_\s-]?executive/i.test(r) || r.toUpperCase() === 'SALES_EXECUTIVE') {
    return 'Sales Executive';
  }
  if (/presales[_\s-]?manager/i.test(r)) return 'Presales Manager';
  // CRM: TERRITORY_DESIGN_MANAGER · DesignMod: territorial_design_manager
  if (
    /territor(y|ial)[_\s-]?design[_\s-]?manager/i.test(r) ||
    r.toUpperCase() === 'TERRITORY_DESIGN_MANAGER' ||
    r.toUpperCase() === 'TERRITORIAL_DESIGN_MANAGER'
  ) {
    return 'Territory Design Manager';
  }
  if (/design[_\s-]?manager/i.test(r)) {
    return 'Design Manager';
  }
  if (/design[_\s-]?lead/i.test(r)) return 'Design Lead';
  if (/designer/i.test(r) && !/manager/i.test(r)) return 'Designer';

  return r
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function isGenericAuthorRole(role?: string | null): boolean {
  const r = String(role || '').trim();
  if (!r) return true;
  if (GENERIC_ROLE_KEYS.has(r.toLowerCase())) return true;
  return !formatJobRole(r);
}

function normalizePersonKey(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export type PeopleRoleLookup = Map<string, string>;

export function buildPeopleRoleLookup(people: HallwayPerson[]): PeopleRoleLookup {
  const map: PeopleRoleLookup = new Map();
  for (const p of people) {
    const role = formatJobRole(p.role);
    if (!role) continue;
    const keys = new Set<string>();
    const add = (v?: string | null) => {
      const k = normalizePersonKey(v);
      if (k) keys.add(k);
    };
    add(p.email);
    add(p.name);
    add(formatPersonName(p.name));
    const local = String(p.email || '').split('@')[0];
    add(local);
    for (const k of keys) {
      if (!map.has(k)) map.set(k, role);
    }
  }
  return map;
}

function lookupRoleFromPeople(
  lookup: PeopleRoleLookup,
  hints: { name?: string; handle?: string; userKey?: string }
): string {
  const candidates = [
    hints.userKey,
    hints.handle,
    hints.name,
    formatPersonName(hints.name),
    hints.userKey?.split('@')[0],
    hints.handle?.split('@')[0],
  ]
    .map(normalizePersonKey)
    .filter(Boolean);

  for (const c of candidates) {
    const hit = lookup.get(c);
    if (hit) return hit;
  }

  for (const c of candidates) {
    if (c.length < 3) continue;
    for (const [key, role] of lookup) {
      if (key.includes(c) || c.includes(key)) return role;
    }
  }
  return '';
}

export function resolveDisplayAuthorRole(
  storedRole: string | undefined,
  hints: { name?: string; handle?: string; userKey?: string },
  lookup: PeopleRoleLookup,
  fallback = 'Team member'
): string {
  if (storedRole && !isGenericAuthorRole(storedRole)) {
    return formatJobRole(storedRole) || storedRole;
  }
  const fromDir = lookupRoleFromPeople(lookup, hints);
  if (fromDir) return fromDir;
  return fallback;
}