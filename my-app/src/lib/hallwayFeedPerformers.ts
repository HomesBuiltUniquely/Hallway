import type { FeedPost } from '../types';

/** Honor chips merged from weekly/monthly board cards onto deal rows. */
export function hasTopPerformerHonorBadge(
  post: { honorBadges?: string[] | null } | null | undefined
): boolean {
  const badges = post?.honorBadges;
  if (!Array.isArray(badges) || badges.length === 0) return false;
  return badges.some((b) => {
    const s = String(b || '');
    return /top of the week/i.test(s) || /^leading\s+/i.test(s);
  });
}

/** Standalone performer cards or deal rows carrying week/month honor badges. */
export function isTopPerformerFeedPost(
  post: Pick<FeedPost, 'type' | 'honorBadges' | 'id'> | null | undefined
): boolean {
  if (!post) return false;
  if (post.type === 'performer') return true;
  return hasTopPerformerHonorBadge(post);
}

/** Rail label when weekly/monthly honor lives on a booking card. */
export function performerHonorRailLabel(honorBadges?: string[] | null): string | null {
  if (!Array.isArray(honorBadges)) return null;
  if (honorBadges.some((b) => /top of the week/i.test(String(b)))) {
    return 'Top Performers — Weekly';
  }
  if (honorBadges.some((b) => /^leading\s+/i.test(String(b)))) {
    return 'Top Performers — This month';
  }
  return null;
}