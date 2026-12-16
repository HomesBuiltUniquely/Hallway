import type { HallwayMonthBookingDeal } from './hallwayBookingFeedFromCrm';
import {
  bookingCanonicalAnnouncementId,
  bookingCanonicalKey,
  legacyBookingAnnouncementId,
} from './hallwayBookingAnnouncementKey';
import {
  bookingCustomerCollapseKeyFromDeal,
  bookingLeadCollapseKey,
  bookingStoryKeyFromDeal,
} from './hallwayBookingStoryKey';

export type BookingDedupeGroup = {
  canonicalKey: string;
  canonicalAnnouncementId: string;
  winner: HallwayMonthBookingDeal;
  supersededBookingIds: string[];
  legacyAnnouncementIds: string[];
};

function recordSortKey(d: HallwayMonthBookingDeal): number {
  const id = Number(d.id);
  const created = d.createdAt ? new Date(d.createdAt).getTime() : 0;
  return (Number.isFinite(id) ? id : 0) * 1e15 + (Number.isFinite(created) ? created : 0);
}

export function dedupeBookingDealsForFeed(deals: HallwayMonthBookingDeal[]): {
  winners: HallwayMonthBookingDeal[];
  groups: BookingDedupeGroup[];
} {
  const byKey = new Map<string, HallwayMonthBookingDeal[]>();
  for (const d of deals) {
    const canonicalKey = bookingCanonicalKey({
      leadId: d.leadId,
      leadType: d.leadType,
      listingDateYmd: d.listingDate,
      assign: d.assign,
      customerName: d.customerName,
      dealValueInr: d.dealValue,
    });
    const list = byKey.get(canonicalKey) || [];
    list.push(d);
    byKey.set(canonicalKey, list);
  }

  const winners: HallwayMonthBookingDeal[] = [];
  const groups: BookingDedupeGroup[] = [];

  for (const [canonicalKey, list] of byKey) {
    const sorted = [...list].sort((a, b) => recordSortKey(a) - recordSortKey(b));
    const winner = sorted[sorted.length - 1];
    const canonicalAnnouncementId = bookingCanonicalAnnouncementId(canonicalKey);
    const supersededBookingIds = sorted.map((x) => String(x.id));
    const legacyAnnouncementIds = [...new Set(supersededBookingIds.map((id) => legacyBookingAnnouncementId(id)))];
    const withMeta: HallwayMonthBookingDeal = {
      ...winner,
      canonicalKey,
      canonicalAnnouncementId,
      supersededBookingIds,
    };
    winners.push(withMeta);
    const needsAliasMerge =
      sorted.length > 1 || legacyBookingAnnouncementId(winner.id) !== canonicalAnnouncementId;
    if (needsAliasMerge) {
      groups.push({
        canonicalKey,
        canonicalAnnouncementId,
        winner: withMeta,
        supersededBookingIds,
        legacyAnnouncementIds,
      });
    }
  }

  winners.sort((a, b) => (a.listingDate < b.listingDate ? 1 : a.listingDate > b.listingDate ? -1 : 0));
  return { winners, groups };
}

export type StoryWinnerDedupeGroup = {
  storyKey: string;
  winner: HallwayMonthBookingDeal;
  legacyAnnouncementIds: string[];
};

/** One live card per rep+customer+INR story (newest CRM row wins). */
export function dedupeBookingWinnersByStoryKey(winners: HallwayMonthBookingDeal[]): {
  winners: HallwayMonthBookingDeal[];
  storyGroups: StoryWinnerDedupeGroup[];
} {
  const byStory = new Map<string, HallwayMonthBookingDeal[]>();
  for (const w of winners) {
    const bucket =
      bookingLeadCollapseKey(w) ||
      bookingCustomerCollapseKeyFromDeal(w) ||
      bookingStoryKeyFromDeal(w) ||
      `__solo:${w.id}`;
    const list = byStory.get(bucket) || [];
    list.push(w);
    byStory.set(bucket, list);
  }

  const nextWinners: HallwayMonthBookingDeal[] = [];
  const storyGroups: StoryWinnerDedupeGroup[] = [];

  for (const [bucket, list] of byStory) {
    const sorted = [...list].sort((a, b) => recordSortKey(a) - recordSortKey(b));
    const winner = sorted[sorted.length - 1];
    const storyKey = bucket.startsWith('__solo:') ? '' : bucket;
    const withMeta: HallwayMonthBookingDeal = {
      ...winner,
      storyKey,
      supersededBookingIds: sorted.map((x) => String(x.id)),
    };
    nextWinners.push(withMeta);
    if (sorted.length > 1 && storyKey) {
      const legacyAnnouncementIds = [
        ...new Set(
          sorted.flatMap((x) => [
            legacyBookingAnnouncementId(x.id),
            x.canonicalAnnouncementId || '',
          ])
        ),
      ].filter(Boolean);
      storyGroups.push({ storyKey, winner: withMeta, legacyAnnouncementIds });
    }
  }

  nextWinners.sort((a, b) =>
    a.listingDate < b.listingDate ? 1 : a.listingDate > b.listingDate ? -1 : 0
  );
  return { winners: nextWinners, storyGroups };
}