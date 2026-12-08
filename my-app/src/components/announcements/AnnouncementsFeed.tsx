'use client';

import React, { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import HubLiveFeedCard from './HubLiveFeedCard';
import { isVisibleMonthlyTopPerformerCardId } from '../../lib/hallwayMonthlyPerformer';
import {
  isVisibleWeeklyTopPerformerCardId,
  resolveWeeklyPerformerContext,
} from '../../lib/hallwayWeeklyPerformer';
import { sortFeedPostsNewestFirst } from '../../lib/hallwayFeedSort';
import { isTopPerformerFeedPost } from '../../lib/hallwayFeedPerformers';
import { homeMainRailScrollClass, homeRailScrollClass } from '../../lib/hallwayHomeLayout';

type TagFilter = 'ALL' | 'DEALS' | 'ANNOUNCEMENTS' | 'PERFORMERS' | 'MILESTONES';

/**
 * Shared company announcements stream (same cards as /announcements).
 * When `compact` is true, ~3 cards are visible with vertical scroll for the rest.
 */
export default function AnnouncementsFeed({
  compact = false,
  variant = 'default',
  fillHeight = false,
}: {
  compact?: boolean;
  variant?: 'default' | 'homeRail';
  /** Parent locked height to right rail — feed flex-fills so bottoms align */
  fillHeight?: boolean;
}) {
  const isHomeRail = variant === 'homeRail' && compact;
  const { announcementPosts, announcementsLoading, searchQuery, setSearchQuery } = useApp();
  const [tagFilter, setTagFilter] = useState<TagFilter>('ALL');

  const eligibleAnnouncements = (announcementPosts || []).filter((post) => {
    if (post.id.startsWith('crm-target-')) return false;
    if (post.id.startsWith('crm-weekly-top-') && !isVisibleWeeklyTopPerformerCardId(post.id)) return false;
    if (post.id.startsWith('crm-monthly-top-') && !isVisibleMonthlyTopPerformerCardId(post.id)) return false;
    if (post.id.startsWith('crm-booking-token-')) return false;
    if (
      String(post.title || '')
        .toLowerCase()
        .startsWith('new token')
    ) {
      return false;
    }
    // Deals: only live crm-booking-* cards (CRM BOOKING + this month source)
    if (post.type === 'booking' && !post.id.startsWith('crm-booking-')) return false;
    return true;
  });

  const weeklyCards = eligibleAnnouncements.filter((p) => p.id.startsWith('crm-weekly-top-'));
  const expectedWeeklyId = resolveWeeklyPerformerContext(new Date()).cardId;
  const keepWeeklyId =
    weeklyCards.find((p) => p.id === expectedWeeklyId)?.id ||
    (weeklyCards.length <= 1
      ? weeklyCards[0]?.id
      : [...weeklyCards].sort((a, b) => String(b.id).localeCompare(String(a.id)))[0]?.id);
  const dedupedAnnouncements =
    weeklyCards.length <= 1
      ? eligibleAnnouncements
      : eligibleAnnouncements.filter(
          (p) => !p.id.startsWith('crm-weekly-top-') || p.id === keepWeeklyId
        );

  const tabCounts = {
    ALL: dedupedAnnouncements.length,
    ANNOUNCEMENTS: dedupedAnnouncements.filter(
      (p) => p.type === 'announcement' || p.type === 'general'
    ).length,
    DEALS: dedupedAnnouncements.filter((p) => p.type === 'booking').length,
    PERFORMERS: dedupedAnnouncements.filter((p) => isTopPerformerFeedPost(p)).length,
    MILESTONES: dedupedAnnouncements.filter((p) => p.type === 'quota').length,
  };

  const allTabs = [
    { id: 'ALL' as const, label: 'All Updates', count: tabCounts.ALL },
    { id: 'ANNOUNCEMENTS' as const, label: 'Company Broadcasts', count: tabCounts.ANNOUNCEMENTS },
    { id: 'DEALS' as const, label: 'Deals & Bookings', count: tabCounts.DEALS },
    { id: 'PERFORMERS' as const, label: 'Top Performers', count: tabCounts.PERFORMERS },
    { id: 'MILESTONES' as const, label: 'Milestones & Targets', count: tabCounts.MILESTONES },
  ];

  const visibleTabs = allTabs.filter((tab) => tab.id === 'ALL' || tab.count > 0);

  useEffect(() => {
    if (tagFilter !== 'ALL' && tabCounts[tagFilter] === 0) {
      setTagFilter('ALL');
    }
  }, [tagFilter, tabCounts.ANNOUNCEMENTS, tabCounts.DEALS, tabCounts.PERFORMERS, tabCounts.MILESTONES]);

  const filteredAnnouncements = dedupedAnnouncements.filter((post) => {
    if (tagFilter === 'DEALS' && post.type !== 'booking') return false;
    if (tagFilter === 'ANNOUNCEMENTS' && post.type !== 'announcement' && post.type !== 'general')
      return false;
    if (tagFilter === 'PERFORMERS' && !isTopPerformerFeedPost(post)) return false;
    if (tagFilter === 'MILESTONES' && post.type !== 'quota') return false;

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        post.title.toLowerCase().includes(q) ||
        post.content.toLowerCase().includes(q) ||
        post.author?.name.toLowerCase().includes(q) ||
        post.comments?.some(
          (c) => c.content.toLowerCase().includes(q) || c.authorName.toLowerCase().includes(q)
        )
      );
    }
    return true;
  });

  const sortedAnnouncements = sortFeedPostsNewestFirst(filteredAnnouncements);

  useEffect(() => {
    const targetId = new URLSearchParams(window.location.search).get('announcement');
    if (!targetId) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const node = document.getElementById(`announcement-${targetId}`);
      tries += 1;
      if (node) {
        node.scrollIntoView({ behavior: 'smooth', block: 'center' });
        window.clearInterval(timer);
      } else if (tries > 20) {
        window.clearInterval(timer);
      }
    }, 400);
    return () => window.clearInterval(timer);
  }, [sortedAnnouncements.length]);

  return (
    <div
      className={
        isHomeRail
          ? fillHeight
            ? 'flex h-full min-h-0 w-full flex-col gap-3'
            : 'flex min-h-0 w-full flex-col gap-3'
          : 'space-y-4'
      }
    >
      <div className="flex shrink-0 flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center flex-wrap gap-1.5">
          {visibleTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTagFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                tagFilter === tab.id
                  ? 'bg-brand text-white shadow-xs font-bold'
                  : 'bg-white dark:bg-panel border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-surface-muted dark:hover:bg-slate-800/60'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {searchQuery && (
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span>
              Filter: <strong>&quot;{searchQuery}&quot;</strong>
            </span>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-rose-500 hover:underline font-semibold cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      <div
        className={
          compact
            ? isHomeRail
              ? fillHeight
                ? `flex min-h-0 w-full flex-1 flex-col gap-3 ${homeRailScrollClass}`
                : `flex min-h-0 w-full flex-col gap-3 ${homeRailScrollClass} ${homeMainRailScrollClass}`
              : `flex w-full flex-col gap-5 scroll-smooth ${homeRailScrollClass} ${homeMainRailScrollClass}`
            : 'flex w-full flex-col gap-5'
        }
      >
        {sortedAnnouncements.map((post) => (
          <div id={`announcement-${post.id}`} key={post.id}>
            <HubLiveFeedCard post={post} compact={isHomeRail} />
          </div>
        ))}
      </div>

      {sortedAnnouncements.length === 0 && (
        <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
          <Megaphone className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-500">
            {announcementsLoading
              ? 'Loading live updates…'
              : tagFilter === 'ANNOUNCEMENTS'
                ? 'No active company broadcasts.'
                : tagFilter === 'PERFORMERS'
                  ? 'No top performer highlights for this period yet.'
                  : 'No announcements matching current filter.'}
          </p>
        </div>
      )}
    </div>
  );
}
