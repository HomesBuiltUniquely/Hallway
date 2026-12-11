'use client';

import { fetchTodayEvents } from '../lib/crmApi';
import { useHallwayQuery } from './useHallwayQuery';
import { useApp } from '../context/AppContext';
import type { HallwayHomeFeedSource } from '../lib/hallwayHomeFeed';
import type { HallwayHomeViewMode } from '../lib/hallwayHomePermissions';

export function useTodayEvents(
  scope: HallwayHomeViewMode = 'my',
  feedSource: HallwayHomeFeedSource = 'crm'
) {
  const { currentUser } = useApp();
  const username =
    (currentUser as { username?: string } | null)?.username ||
    (typeof window !== 'undefined'
      ? window.localStorage.getItem('crm_login_username') || undefined
      : undefined);
  const { data, loading, error, refetch } = useHallwayQuery(
    (token, signal) =>
      fetchTodayEvents(token, signal, {
        scope,
        name: currentUser?.name,
        username,
        email: currentUser?.email,
        role: currentUser?.role,
        department: currentUser?.department,
        userId: currentUser?.id,
        feedSource,
      }),
    [
      scope,
      feedSource,
      currentUser?.name,
      username,
      currentUser?.email,
      currentUser?.role,
      currentUser?.department,
      currentUser?.id,
    ]
  );

  return { data, loading, error, refetch };
}
