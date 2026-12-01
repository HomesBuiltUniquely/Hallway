import type { FeedPost } from '../types/index';
import { parseAmountFromText } from './crmAnnouncementsGenerator';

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
  }
): void {
  const {
    announcementsMap,
    currentPostsMap,
    mergeReactions,
    mergeComments,
    viewerKey,
    cleanContent,
  } = options;

  for (const raw of dbArchiveRows) {
    const archived = bookingPostFromDbAnnouncement(raw);
    if (!archived?.id) continue;
    if (postsMap.has(archived.id)) continue;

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