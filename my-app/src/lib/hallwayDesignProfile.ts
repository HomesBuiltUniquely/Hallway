import { formatJobRole, isGenericAuthorRole } from './hallwayAuthorRole';

export type DesignModProfile = {
  email: string;
  name: string;
  roleRaw: string;
  roleDisplay: string;
  avatarUrl: string;
};

let profileImageColumn: 'profileImage' | 'profile_image' | null | undefined;

function designFrontendBase(): string {
  const base =
    process.env.DESIGN_MODULE_FRONTEND_URL ||
    process.env.NEXT_PUBLIC_DESIGN_MODULE_FRONTEND_URL ||
    'https://design.hubinterior.com';
  return String(base).replace(/\/$/, '');
}

/** Turn DesignMod.users.profileImage into a browser-loadable URL (no copy into hallway_db). */
export function normalizeDesignProfileImageUrl(raw?: string | null): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('//')) return `https:${value}`;
  const path = value.startsWith('/') ? value : `/${value}`;
  return `${designFrontendBase()}${path}`;
}

function normEmail(v?: string | null): string {
  return String(v || '')
    .trim()
    .toLowerCase();
}

function normNameKey(v?: string | null): string {
  return String(v || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function mapDesignRow(row: any): DesignModProfile {
  const email = normEmail(row.email);
  const name = String(row.name || '').trim();
  const roleRaw = String(row.role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  const imageRaw =
    row.profileImage ?? row.profile_image ?? row.profilePhoto ?? row.profile_photo ?? '';
  return {
    email,
    name,
    roleRaw,
    roleDisplay: formatJobRole(roleRaw) || roleRaw.replace(/_/g, ' ').trim() || 'Designer',
    avatarUrl: normalizeDesignProfileImageUrl(imageRaw),
  };
}

async function resolveProfileImageColumn(designDb: string): Promise<string | null> {
  if (profileImageColumn !== undefined) {
    if (!profileImageColumn) return null;
    return profileImageColumn;
  }
  const { getPool } = await import('./db');
  const pool = getPool();
  for (const col of ['profileImage', 'profile_image'] as const) {
    try {
      await pool.query(`SELECT ${col} FROM ${designDb}.users LIMIT 1`);
      profileImageColumn = col;
      return col;
    } catch {
      /* try next */
    }
  }
  profileImageColumn = null;
  return null;
}

/**
 * Batch lookup DesignMod.users for engagement avatars + design roles (single query per feed load).
 */
export async function loadDesignModProfilesBatch(input: {
  emails?: string[];
  names?: string[];
}): Promise<{ byEmail: Map<string, DesignModProfile>; byName: Map<string, DesignModProfile> }> {
  const byEmail = new Map<string, DesignModProfile>();
  const byName = new Map<string, DesignModProfile>();
  const emails = [...new Set((input.emails || []).map(normEmail).filter((e) => e.includes('@')))];
  const names = [...new Set((input.names || []).map(normNameKey).filter(Boolean))];
  if (emails.length === 0 && names.length === 0) {
    return { byEmail, byName };
  }

  try {
    const { getPool } = await import('./db');
    const pool = getPool();
    const designDb = process.env.DESIGN_DB_NAME || 'DesignMod';
    const imageCol = await resolveProfileImageColumn(designDb);
    const imageSelect = imageCol ? `, ${imageCol} AS profileImage` : '';

    const emailPlaceholders = emails.map(() => '?').join(',');
    const namePlaceholders = names.map(() => '?').join(',');
    const parts: string[] = [];
    const params: string[] = [];
    if (emails.length > 0) {
      parts.push(`LOWER(TRIM(email)) IN (${emailPlaceholders})`);
      params.push(...emails);
    }
    if (names.length > 0) {
      parts.push(`LOWER(TRIM(name)) IN (${namePlaceholders})`);
      params.push(...names);
    }

    const [rows]: any = await pool.query(
      `
      SELECT LOWER(TRIM(email)) AS email, name, role${imageSelect}
      FROM ${designDb}.users
      WHERE ${parts.join(' OR ')}
      LIMIT 500
      `,
      params
    );

    for (const row of Array.isArray(rows) ? rows : []) {
      const profile = mapDesignRow(row);
      if (profile.email) byEmail.set(profile.email, profile);
      const nk = normNameKey(profile.name);
      if (nk && !byName.has(nk)) byName.set(nk, profile);
    }
  } catch (err) {
    console.warn('[loadDesignModProfilesBatch]', err);
  }

  return { byEmail, byName };
}

export function pickDesignProfile(
  lookup: { byEmail: Map<string, DesignModProfile>; byName: Map<string, DesignModProfile> },
  hints: { email?: string; name?: string; handle?: string }
): DesignModProfile | null {
  const email = normEmail(hints.email || (hints.handle?.includes('@') ? hints.handle : ''));
  if (email && lookup.byEmail.has(email)) return lookup.byEmail.get(email)!;

  const handle = String(hints.handle || '').trim().toLowerCase();
  if (handle.includes('@') && lookup.byEmail.has(handle)) return lookup.byEmail.get(handle)!;

  const nameKey = normNameKey(hints.name);
  if (nameKey && lookup.byName.has(nameKey)) return lookup.byName.get(nameKey)!;

  return null;
}

export function effectiveEngagementRole(storedRole: string | undefined, profile: DesignModProfile | null): string {
  // DesignMod.users is source of truth for design-module identities (role + photo).
  if (profile?.roleDisplay) return profile.roleDisplay;
  if (storedRole && !isGenericAuthorRole(storedRole)) {
    return formatJobRole(storedRole) || storedRole;
  }
  return 'Team member';
}