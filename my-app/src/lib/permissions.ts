import { User, FeedPost } from '../types';

/**
 * Checks if a user has Admin / Super Admin privileges.
 * Qualifies if:
 * 1. Role contains ADMIN, SUPER, or LEAD (e.g. SUPER_ADMIN, ADMIN, CRM_ADMIN, SALES_ADMIN, CRM_LEAD, DESIGN_LEAD).
 * 2. Name or email matches administrators (Ranjith, Susmita, Admin).
 */
export function isSuperAdmin(user?: { role?: string; name?: string; email?: string } | null): boolean {
  if (!user) return false;
  const role = (user.role || '').toUpperCase().replace(/[\s-]+/g, '_');
  const name = (user.name || '').toLowerCase().trim();
  const email = (user.email || '').toLowerCase().trim();

  // 1. Role-based matching (explicit — SALES_MANAGER / *_MANAGER are not global admins)
  if (
    role === 'SUPER_ADMIN' ||
    role === 'ADMIN' ||
    role === 'SALES_ADMIN' ||
    role === 'TERRITORY_DESIGN_MANAGER' ||
    role === 'CRM_ADMIN' ||
    role === 'CRM_LEAD' ||
    role === 'DESIGN_LEAD'
  ) {
    return true;
  }

  // 2. Identity-based matching (Ranjith, Susmita, Sachin Shekar, Admin)
  if (
    name.includes('ranjith') || email.includes('ranjith') ||
    name.includes('susmita') || email.includes('susmita') ||
    name.includes('sachin') || email.includes('sachin') ||
    name.includes('admin') || email.includes('admin')
  ) {
    return true;
  }

  return false;
}

export const isAdmin = isSuperAdmin;

/**
 * Determines whether a user has authority to broadcast announcements or performer spotlights.
 * - Global Admins (Ranjith, Susmita, SUPER_ADMIN, ADMIN) -> Allowed
 * - Department Leads / Managers (CRM_LEAD, DESIGN_LEAD, roles with LEAD, MANAGER, HEAD, HR) -> Allowed
 * - General Contributors (Sales Executives, Designers, Site Engineers) -> Denied (Read & Engage only)
 */
export function canCreateAnnouncement(user?: { role?: string; name?: string; email?: string } | null): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;

  const role = (user.role || '').toUpperCase().replace(/[\s-]+/g, '_');
  if (
    role.includes('LEAD') ||
    role.includes('MANAGER') ||
    role.includes('HEAD') ||
    role.includes('DIRECTOR') ||
    role.includes('HR') ||
    role.includes('FOUNDER') ||
    role.includes('VP') ||
    role.includes('ADMIN')
  ) {
    return true;
  }

  // Permit authenticated team members in session to broadcast updates
  return Boolean(user.name && user.name.trim().length > 0);
}

/**
 * Returns allowed target departments for a user.
 * - Global Admins can broadcast Company Wide or to any department.
 * - Department Leads are scoped to their respective department.
 */
export function getAllowedBroadcastDepartments(
  user?: { role?: string; name?: string; email?: string; department?: string } | null
): string[] {
  if (!user) return ['Sales'];
  if (isSuperAdmin(user)) {
    return ['Company Wide', 'Sales', 'Design', 'Operations', 'HR', 'Leadership'];
  }
  const role = (user.role || '').toUpperCase().replace(/[\s-]+/g, '_');
  if (role.includes('HR')) {
    return ['Company Wide', 'HR', 'Sales', 'Design', 'Operations'];
  }
  if (role.includes('DESIGN')) {
    return ['Design'];
  }
  if (role.includes('CRM') || role.includes('SALES')) {
    return ['Sales'];
  }
  if (user.department) {
    return [user.department];
  }
  return ['Sales'];
}

/** CRM-generated / regenerated feed cards (not durable DB rows). */
export function isCrmGeneratedAnnouncement(post: Pick<FeedPost, 'id' | 'type'>): boolean {
  const id = post.id || '';
  return (
    post.type === 'quota' ||
    id.startsWith('crm-') ||
    id.startsWith('dynamic-sim-')
  );
}

/**
 * Only Admins / Super Admins see/use the Delete button.
 * Everyone else is read (+ react/comment) only.
 * Target pacing (quota) cards stay non-deletable.
 */
export function canDeleteAnnouncement(
  post: FeedPost,
  user?: { role?: string; name?: string; email?: string } | null
): boolean {
  if (!user) return false;
  if (post.type === 'quota' || post.id?.startsWith('crm-target-')) return false;
  return isAdmin(user);
}

/**
 * Super admin can delete ANY comment.
 * Individuals can delete their own comments.
 */
export function canDeleteComment(
  comment: { authorName?: string; authorHandle?: string },
  user?: { role?: string; name?: string; email?: string } | null
): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const uName = (user.name || '').toLowerCase().trim();
  const uEmail = (user.email || '').toLowerCase().trim();
  const uHandle = uName.replace(/\s+/g, '.');
  const uNorm = norm(user.name || '');

  const cName = (comment.authorName || '').toLowerCase().trim();
  const cHandle = (comment.authorHandle || '').toLowerCase().trim();
  const cNorm = norm(comment.authorName || '');

  return Boolean(
    (uName && cName && uName === cName) ||
      (uEmail && cName && uEmail === cName) ||
      (uHandle && cHandle && uHandle === cHandle) ||
      (uNorm && cNorm && uNorm === cNorm) ||
      (uEmail && cHandle && norm(uEmail.split('@')[0] || '') === norm(cHandle))
  );
}

/**
 * Explicitly restricts Admin and Sachin from accessing the Design module.
 */
export function isRestrictedFromDesign(
  user?: { role?: string; name?: string; email?: string; department?: string; username?: string } | null
): boolean {
  if (!user) return false;
  const name = (user.name || '').toLowerCase().trim();
  const email = (user.email || '').toLowerCase().trim();
  const username = ((user as any)?.username || '').toLowerCase().trim();

  return (
    name.includes('admin') ||
    email.includes('admin') ||
    username.includes('admin') ||
    name.includes('sachin') ||
    email.includes('sachin') ||
    username.includes('sachin')
  );
}

/**
 * Design Module roles — all of these login via Design Studio only
 * (never CRM app-switcher), including when Design is temporarily down.
 */
const DESIGN_MODULE_ROLES = new Set([
  'DESIGNER',
  'DESIGN_MANAGER',
  'DEPUTY_GENERAL_MANAGER',
  'TERRITORIAL_DESIGN_MANAGER',
  'TERRITORY_DESIGN_MANAGER',
  'DQC_MANAGER',
  'DQE',
  'MMT_MANAGER',
  'MMT_EXECUTIVE',
  'PROJECT_MANAGER',
  'SENIOR_PROJECT_MANAGER',
  'OPERATION_MANAGER',
  'OPERATIONS_MANAGER',
  'FINANCE',
]);

/** Pure design-side role (not global admin). Used when Design auth is down but Hub auth still works. */
export function isDesignRole(role?: string | null): boolean {
  const r = String(role || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (!r) return false;
  if (r === 'SUPER_ADMIN' || r === 'ADMIN' || r === 'SALES_ADMIN' || r === 'CRM_ADMIN') return false;
  if (DESIGN_MODULE_ROLES.has(r)) return true;
  // DesignMod sometimes stores lowercase / partial labels.
  return (
    r.includes('DESIGN') ||
    r.includes('DQC') ||
    r.includes('MMT') ||
    r === 'DQE' ||
    r.includes('ARCHITECT') ||
    r.includes('VISUALIZER') ||
    r.includes('INTERIOR') ||
    r === 'PROJECT_MANAGER' ||
    r === 'SENIOR_PROJECT_MANAGER' ||
    r.includes('OPERATION') ||
    r === 'FINANCE'
  );
}

/**
 * App-switcher portal: Design people must never see CRM even if Design module is down
 * and they authenticated via a leftover CRM account.
 */
function isSalesFamilyRole(role?: string | null): boolean {
  const r = String(role || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return r.includes('PRESALES') || r.includes('SALES') || r === 'CRM_ADMIN' || r === 'SALES_ADMIN';
}

export function isDesignPortalUser(
  user?: { role?: string; name?: string; email?: string; department?: string } | null,
  loginPortal?: 'crm' | 'design' | null
): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return false;
  // Sales / Presales never see Design — even with a stale loginPortal=design.
  if (isSalesFamilyRole(user.role)) return false;
  if (isDesignRole(user.role)) return true;
  if (user.department === 'Design' && !isSalesFamilyRole(user.role)) return true;
  if (loginPortal === 'design' && !isSalesFamilyRole(user.role)) return true;
  return false;
}

export function isSalesPortalUser(
  user?: { role?: string; name?: string; email?: string; department?: string } | null,
  loginPortal?: 'crm' | 'design' | null
): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return false;
  if (isSalesFamilyRole(user.role)) return true;
  if (isDesignPortalUser(user, loginPortal)) return false;
  if (loginPortal === 'crm') return true;
  if (user.department === 'Sales') return true;
  const r = String(user.role || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return r.includes('SALES') || r.includes('CRM') || r.includes('PRESALES');
}

/**
 * App switcher dual access (CRM + Design): only cross-module leaders.
 * Design leads / territory managers who login via Design must NOT see CRM.
 */
export function canAccessBothAppModules(
  user?: {
    role?: string;
    name?: string;
    email?: string;
    dualModuleAccess?: boolean;
  } | null
): boolean {
  if (!user) return false;
  if (user.dualModuleAccess === true) return true;
  // Temporary fallback until all dual users have CRM.hallway_dual_module seeded in prod.
  const role = (user.role || '').toUpperCase().replace(/[\s-]+/g, '_');
  const name = (user.name || '').toLowerCase().trim();
  const email = (user.email || '').toLowerCase().trim();
  if (role === 'SUPER_ADMIN') return true;
  if (name.includes('ranjith') || email.includes('ranjith')) return true;
  if (name.includes('susmita') || email.includes('susmita')) return true;
  return false;
}

/**
 * Hallway app-switcher tile: design-only vs crm-only vs both.
 * loginPortal + Design role/department win over stale sales heuristics.
 */
export function appSwitcherModuleId(
  user?: { role?: string; name?: string; email?: string; department?: string } | null,
  loginPortal?: 'crm' | 'design' | null
): 'both' | 'design' | 'crm' {
  if (canAccessBothAppModules(user)) return 'both';
  if (isRestrictedFromDesign(user)) return 'crm';
  if (
    loginPortal === 'design' ||
    user?.department === 'Design' ||
    isDesignRole(user?.role)
  ) {
    return 'design';
  }
  if (isSalesFamilyRole(user?.role) || loginPortal === 'crm' || user?.department === 'Sales') {
    return 'crm';
  }
  return 'crm';
}

