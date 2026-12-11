import type { HallwayHomeFeedSource } from './hallwayHomeFeed';
import { defaultHomeFeedSource, HALLWAY_HOME_FEED_STORAGE_KEY } from './hallwayHomeFeed';
import { canAccessBothAppModules, isDesignRole } from './permissions';
import type { User } from '../types';

/** Dual-module users pick CRM vs Design data for Today + My Actions (one choice, both widgets). */
export function isDualCorridorUser(
  user?: Pick<User, 'role' | 'name' | 'email' | 'department' | 'dualModuleAccess'> | null
): boolean {
  return canAccessBothAppModules(user);
}

export function readPersistedHomeCorridorFeed(): HallwayHomeFeedSource | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(HALLWAY_HOME_FEED_STORAGE_KEY);
    if (raw === 'crm' || raw === 'design') return raw;
  } catch {
    /* ignore */
  }
  return null;
}

export function resolveHomeCorridorFeedForUser(user?: User | null): HallwayHomeFeedSource {
  if (!user) return 'crm';
  if (!isDualCorridorUser(user)) {
    if (user.department === 'Design' || isDesignRole(user.role)) return 'design';
    return 'crm';
  }
  return readPersistedHomeCorridorFeed() || defaultHomeFeedSource(user);
}

/** Whether Today / Actions should use Design BFF for the active corridor choice. */
export function corridorActsAsDesign(
  user?: User | null,
  feed?: HallwayHomeFeedSource
): boolean {
  if (!user) return false;
  if (isDualCorridorUser(user)) return feed === 'design';
  return user.department === 'Design' || isDesignRole(user.role);
}