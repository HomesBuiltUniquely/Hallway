'use client';

import { useApp } from '../context/AppContext';
import { isDualCorridorUser } from '../lib/hallwayDualHomeFeed';
import type { HallwayHomeFeedSource } from '../lib/hallwayHomeFeed';

/**
 * Shared CRM | Design corridor for Today + My Actions (state lives in AppContext).
 */
export function useHomeFeedSource(): {
  feedSource: HallwayHomeFeedSource;
  setFeedSource: (v: HallwayHomeFeedSource) => void;
  showFeedToggle: boolean;
} {
  const { currentUser, homeCorridorFeed, setHomeCorridorFeed } = useApp();
  return {
    feedSource: homeCorridorFeed,
    setFeedSource: setHomeCorridorFeed,
    showFeedToggle: isDualCorridorUser(currentUser),
  };
}