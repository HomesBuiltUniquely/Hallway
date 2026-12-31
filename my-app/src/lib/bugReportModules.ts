import { canAccessBothAppModules, isDesignRole, isSuperAdmin } from './permissions';
import type { BugModule } from '../types/bugs';

export type BugReporterUser = {
  role?: string;
  name?: string;
  email?: string;
  department?: string;
  dualModuleAccess?: boolean;
};

/** Modules shown on Report a Bug for the logged-in employee. */
export function reportBugModuleOptions(user?: BugReporterUser | null): BugModule[] {
  if (!user) return ['CRM'];
  if (isSuperAdmin(user) || canAccessBothAppModules(user)) {
    return ['CRM', 'Design'];
  }
  const dept = (user.department || '').toLowerCase();
  if (isDesignRole(user.role) || dept === 'design') {
    return ['Design'];
  }
  return ['CRM'];
}

export function defaultReportBugModule(user?: BugReporterUser | null): BugModule {
  const options = reportBugModuleOptions(user);
  if (options.length === 1) return options[0];
  const dept = (user?.department || '').toLowerCase();
  if (dept === 'design' || isDesignRole(user?.role)) return 'Design';
  return 'CRM';
}