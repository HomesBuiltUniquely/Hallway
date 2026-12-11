import { canAccessBothAppModules } from './permissions';

/** Home Today / My Actions data source for dual-module leaders. */
export type HallwayHomeFeedSource = 'crm' | 'design';

export const HALLWAY_HOME_FEED_STORAGE_KEY = 'hallway-home-feed-source';

export function defaultHomeFeedForLeader(user: {
  name?: string;
  email?: string;
}): HallwayHomeFeedSource {
  const name = (user.name || '').toLowerCase();
  const email = (user.email || '').toLowerCase();
  if (name.includes('susmita') || email.includes('susmita')) return 'design';
  return 'crm';
}

export function defaultHomeFeedSource(user?: {
  name?: string;
  email?: string;
  role?: string;
  dualModuleAccess?: boolean;
  defaultHomeFeed?: HallwayHomeFeedSource;
} | null): HallwayHomeFeedSource {
  if (!user || !canAccessBothAppModules(user)) return 'crm';
  if (user.defaultHomeFeed === 'crm' || user.defaultHomeFeed === 'design') {
    return user.defaultHomeFeed;
  }
  return defaultHomeFeedForLeader(user);
}