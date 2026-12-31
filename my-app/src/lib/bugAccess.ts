import { isSuperAdmin } from './permissions';
import type { BugReport } from '../types/bugs';

export function canAccessBugAdmin(
  user?: { role?: string; name?: string; email?: string } | null
): boolean {
  return isSuperAdmin(user);
}

export function isBugAdminPath(pathname: string): boolean {
  return pathname === '/support/bugs' || pathname.startsWith('/support/bugs/');
}

export function isBugResolutionCenterPath(pathname: string): boolean {
  if (pathname === '/support/bugs') return true;
  if (!pathname.startsWith('/support/bugs/')) return false;
  return pathname !== '/support/bugs/all' && pathname !== '/support/bugs/reports';
}

export function canAccessBugEmployee(
  user?: { role?: string; name?: string; email?: string } | null
): boolean {
  if (!user) return false;
  if (canAccessBugAdmin(user)) return false;
  return Boolean((user.name || user.email || '').trim());
}

function normIdentity(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function reporterMatchesUser(
  bug: Pick<BugReport, 'reporter'>,
  user?: { name?: string; email?: string } | null
): boolean {
  if (!user) return false;
  const reporter = normIdentity(bug.reporter);
  const name = normIdentity(user.name || '');
  const email = normIdentity(user.email || '');
  const emailLocal = email.split('@')[0] || '';
  if (name && reporter === name) return true;
  if (name && reporter.includes(name)) return true;
  if (name && name.includes(reporter)) return true;
  if (emailLocal && reporter.replace(/\s/g, '').includes(emailLocal.replace(/\s/g, ''))) {
    return true;
  }
  return false;
}

export function isEmployeeBugPath(pathname: string): boolean {
  return pathname === '/support/my-bugs' || pathname.startsWith('/support/my-bugs/');
}

export function employeeBugDetailHref(id: string): string {
  return `/support/my-bugs/${id}`;
}