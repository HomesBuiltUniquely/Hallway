import type { FeedPost } from '../types/index';
import { parseAmountFromText } from './crmAnnouncementsGenerator';
import {
  isAliasBookingAnnouncementId,
  isCanonicalBookingAnnouncementId,
} from './hallwayBookingAnnouncementKey';
import {
  bookingCustomerCollapseKey,
  bookingStoryKeyFromAnnouncement,
} from './hallwayBookingStoryKey';
import { matchKeysForBookingAnnouncement } from './hallwayConfirmedBookingGuard';

const BOOKING_CARD_PREFIX = 'crm-booking-';
const TOKEN_BOOKING_PREFIX = 'crm-booking-token-';

export function isPersistedBookingAnnouncement(post: { id?: string }): boolean {
  const id = String(post?.id || '');
  if (!id.startsWith(BOOKING_CARD_PREFIX)) return false;
  if (id.startsWith(TOKEN_BOOKING_PREFIX)) return false;
  return true;
}

/** DB row → feed booking card; null if amount cannot be parsed (generator parity). */
export function bookingPostFromDbAnnouncement(row: FeedPost): FeedPost | null {
  if (!isPersistedBookingAnnouncement(row)) return null;

  const haystack = `${row.title || ''} ${row.content || ''}`;
  const parsed = parseAmountFromText(haystack);
  if (!parsed.formatted || parsed.valueInr <= 0) return null;

  const iconEmoji = /big one closed/i.test(String(row.title || '')) ? '💰' : '💰';
  const reactions = row.reactions || {
    thumbsUp: 0,
    clap: 0,
    heart: 0,
    fire: 0,
    party: 0,
    hundred: 0,
    rocket: 0,
  };

  return {
    ...row,
    type: 'booking',
    categoryColor: row.categoryColor || '#10B981',
    iconEmoji: row.iconEmoji || iconEmoji,
    quoteFormatted: row.quoteFormatted || parsed.formatted,
    timestamp: row.timestamp || 'Recent',
    department: row.department || 'Sales',
    reactions,
    comments: row.comments || [],
    commentsCount: Math.max(row.commentsCount || 0, row.comments?.length || 0),
    honorBadges: undefined,
  };
}

export type MergeReactionsFn = (
  primary?: FeedPost['reactions'],
  secondary?: FeedPost['reactions'],
  viewerKey?: string
) => FeedPost['reactions'];

export type MergeCommentsFn = (
  primary?: FeedPost['comments'],
  secondary?: FeedPost['comments']
) => FeedPost['comments'];

/**
 * Add persisted booking cards not covered by live CRM snippets.
 * Live snippets in `postsMap` are authoritative for title/content/quote/honors.
 */
export function mergeArchivedBookingsIntoMap(
  postsMap: Map<string, FeedPost>,
  dbArchiveRows: FeedPost[],
  options: {
    announcementsMap: Map<string, FeedPost>;
    currentPostsMap: Map<string, FeedPost>;
    mergeReactions: MergeReactionsFn;
    mergeComments: MergeCommentsFn;
    viewerKey: string;
    cleanContent: (raw?: string) => string;
    /** Canonical + legacy ids currently on the live CRM feed — do not inject orphan legacy rows */
    liveBookingAnnouncementIds?: Set<string>;
    /**
     * CRM BOOKING-tab match keys (lead / customer / story). When set, archive cards
     * must match — token-stage ghosts never re-enter the feed.
     */
    confirmedBookingKeys?: Set<string>;
  }
): void {
  const {
    announcementsMap,
    currentPostsMap,
    mergeReactions,
    mergeComments,
    viewerKey,
    cleanContent,
    liveBookingAnnouncementIds,
    confirmedBookingKeys,
  } = options;

  const canonicalKeysLive = new Set<string>();
  const storyKeysLive = new Set<string>();
  for (const post of postsMap.values()) {
    const raw = (post as { rawBooking?: { canonicalKey?: string; storyKey?: string } }).rawBooking;
    if (raw?.canonicalKey) canonicalKeysLive.add(raw.canonicalKey);
    if (raw?.storyKey) storyKeysLive.add(raw.storyKey);
    else {
      const ck = bookingCustomerCollapseKey(
        post.title || '',
        post.content || '',
        post.author?.name
      );
      const sk =
        ck ||
        bookingStoryKeyFromAnnouncement(post.title || '', post.content || '', post.author?.name);
      if (sk) storyKeysLive.add(sk);
    }
  }

  for (const raw of dbArchiveRows) {
    const archived = bookingPostFromDbAnnouncement(raw);
    if (!archived?.id) continue;
    if (postsMap.has(archived.id)) continue;

    const archMatchKeys = matchKeysForBookingAnnouncement({
      id: archived.id,
      title: archived.title,
      content: archived.content,
      authorName: archived.author?.name,
    });
    // CRM BOOKING + punch only — never re-inject token-stage celebration ghosts.
    if (confirmedBookingKeys && confirmedBookingKeys.size > 0) {
      const liveHit = liveBookingAnnouncementIds?.has(archived.id);
      const confirmedHit = archMatchKeys.some((k) => confirmedBookingKeys.has(k));
      if (!liveHit && !confirmedHit) continue;
    }

    if (
      isAliasBookingAnnouncementId(archived.id) &&
      liveBookingAnnouncementIds &&
      !liveBookingAnnouncementIds.has(archived.id)
    ) {
      const archStory = bookingStoryKeyFromAnnouncement(
        archived.title || '',
        archived.content || '',
        archived.author?.name
      );
      if (archStory && storyKeysLive.has(archStory)) continue;
    }
    const archKey = (raw as { rawBooking?: { canonicalKey?: string } }).rawBooking?.canonicalKey;
    if (archKey && canonicalKeysLive.has(archKey)) continue;
    const archStory = bookingStoryKeyFromAnnouncement(
      archived.title || '',
      archived.content || '',
      archived.author?.name
    );
    if (archStory && storyKeysLive.has(archStory)) continue;

    const dbPost = announcementsMap.get(archived.id);
    const localPost = currentPostsMap.get(archived.id);
    const reactions = mergeReactions(
      mergeReactions(dbPost?.reactions, localPost?.reactions, viewerKey),
      archived.reactions,
      viewerKey
    );
    const comments = mergeComments(
      mergeComments(dbPost?.comments, localPost?.comments),
      archived.comments
    );
    const mergedCreatedAt =
      dbPost?.createdAt ??
      localPost?.createdAt ??
      archived.createdAt;

    postsMap.set(archived.id, {
      ...archived,
      content: cleanContent(archived.content),
      createdAt: mergedCreatedAt,
      reactions,
      comments,
      commentsCount: Math.max(archived.commentsCount || 0, comments.length),
    });
  }
}

export function collectDbBookingArchive(announcementsData: FeedPost[]): FeedPost[] {
  return announcementsData.filter((p) => isPersistedBookingAnnouncement(p));
}

/** Client safety net: one booking card per rawBooking.canonicalKey. */
export function collapseBookingPostsByCanonicalKey(
  posts: FeedPost[],
  options: {
    mergeReactions: MergeReactionsFn;
    mergeComments: MergeCommentsFn;
    viewerKey: string;
  }
): FeedPost[] {
  const { mergeReactions, mergeComments, viewerKey } = options;
  const bookings: FeedPost[] = [];
  const other: FeedPost[] = [];
  for (const p of posts) {
    if (p.type === 'booking' && String(p.id || '').startsWith('crm-booking-')) bookings.push(p);
    else other.push(p);
  }
  const byKey = new Map<string, FeedPost>();
  for (const p of bookings) {
    const raw = p.rawBooking as { canonicalKey?: string; storyKey?: string } | undefined;
    const storyKey =
      raw?.storyKey ||
      bookingStoryKeyFromAnnouncement(p.title || '', p.content || '', p.author?.name);
    const custKey = bookingCustomerCollapseKey(p.title || '', p.content || '', p.author?.name);
    const key = custKey || storyKey || raw?.canonicalKey || String(p.id);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, p);
      continue;
    }
    const preferNew =
      isCanonicalBookingAnnouncementId(String(p.id || '')) &&
      !isCanonicalBookingAnnouncementId(String(prev.id || ''));
    const preferLead =
      String(p.id || '').includes('crm-booking-lead') ||
      String(p.id || '').includes('crm-booking-story-') ||
      String(p.id || '').includes('crm-booking-canonical');
    const prevLead =
      String(prev.id || '').includes('crm-booking-lead') ||
      String(prev.id || '').includes('crm-booking-story-') ||
      String(prev.id || '').includes('crm-booking-canonical');
    const pickP = preferNew || (preferLead && !prevLead);
    const keep = pickP ? p : prev;
    const drop = keep === p ? prev : p;
    const honorBadges = [
      ...new Set([...(keep.honorBadges || []), ...(drop.honorBadges || [])]),
    ];
    byKey.set(key, {
      ...keep,
      honorBadges: honorBadges.length ? honorBadges : keep.honorBadges || drop.honorBadges,
      reactions: mergeReactions(mergeReactions(keep.reactions, drop.reactions, viewerKey), undefined, viewerKey),
      comments: mergeComments(keep.comments, drop.comments),
      commentsCount: Math.max(
        keep.commentsCount || 0,
        drop.commentsCount || 0,
        mergeComments(keep.comments, drop.comments).length
      ),
    });
  }
  return [...other, ...byKey.values()];
}