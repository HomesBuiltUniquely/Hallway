import type { Pool } from 'mysql2/promise';
import {
  bookingCanonicalKey,
  bookingStoryAnnouncementId,
  isAliasBookingAnnouncementId,
  isCanonicalBookingAnnouncementId,
  legacyBookingAnnouncementId,
  leadCollapseKeyFromBookingAnnouncementId,
  parseLegacyBookingRecordIdFromAnnouncementId,
} from './hallwayBookingAnnouncementKey';
import { dedupeBookingDealsForFeed } from './hallwayBookingFeedDedupe';
import type { HallwayMonthBookingDeal } from './hallwayBookingFeedFromCrm';
import { loadBookingsByIds, loadThisMonthBookingDeals } from './hallwayBookingFeedFromCrm';
import { ensureHallwaySchema, mergeBookingAnnouncementAliases, type BookingWinnerCopy } from './db';
import {
  bookingCustomerCollapseKey,
  bookingLeadCollapseKey,
  bookingStoryKeyFromAnnouncement,
  bookingStoryKeyFromDeal,
} from './hallwayBookingStoryKey';

export type ReconcileGroupPreview = {
  canonicalAnnouncementId: string;
  canonicalKey: string;
  storyKey: string;
  legacyAnnouncementIds: string[];
  winnerBookingId: string | null;
  titleSample: string;
};

export async function listBookingAnnouncementIds(pool: Pool): Promise<string[]> {
  await ensureHallwaySchema();
  const [rows] = await pool.query<any[]>(
    `SELECT id FROM announcements WHERE id LIKE 'crm-booking-%' AND id NOT LIKE 'crm-booking-token-%'`
  );
  return rows.map((r) => String(r.id));
}

function copyFromDeal(d: HallwayMonthBookingDeal): BookingWinnerCopy {
  const big = Number(d.dealValue) >= 1_000_000;
  const customer = d.customerName ? d.customerName : '';
  const home = customer ? `${customer}'s home` : 'a home';
  const amount = `₹${(Number(d.dealValue) / 100_000).toFixed(2)}L`;
  const rep = d.assign || 'Sales';
  const title = big ? `Big one closed — ${rep}` : `New booking — ${rep}`;
  const content = big
    ? `${rep} closed ${home} for ${amount}.`
    : `${rep} booked ${home} for ${amount}.`;
  return {
    title,
    content,
    timestampText: d.listingDate,
    author: { name: rep },
    department: 'Sales',
  };
}

function copyFromAnnouncementRow(row: {
  title?: string;
  content?: string;
  timestamp_text?: string | null;
  author_name?: string | null;
}): BookingWinnerCopy {
  return {
    title: String(row.title || 'Booking'),
    content: String(row.content || ''),
    timestampText: row.timestamp_text ? String(row.timestamp_text).slice(0, 10) : undefined,
    author: { name: String(row.author_name || 'Sales') },
    department: 'Sales',
  };
}

function pickCanonicalAnnouncementIdForGroup(
  storyKey: string,
  announcementIds: string[],
  rows: { id: string; created_at?: Date | string | null }[]
): string {
  const leadCanonical = announcementIds.filter((id) => id.startsWith('crm-booking-lead-'));
  if (leadCanonical.length) {
    const byCreated = [...leadCanonical].sort((a, b) => {
      const ra = rows.find((r) => r.id === a);
      const rb = rows.find((r) => r.id === b);
      const ta = ra?.created_at ? new Date(ra.created_at).getTime() : 0;
      const tb = rb?.created_at ? new Date(rb.created_at).getTime() : 0;
      return tb - ta;
    });
    return byCreated[0];
  }
  const storyCanonical = announcementIds.find((id) => id.startsWith('crm-booking-story-'));
  if (storyCanonical) return storyCanonical;
  if (storyKey) return bookingStoryAnnouncementId(storyKey);
  return announcementIds[0];
}

/**
 * Group booking announcement rows by story key (rep + customer + INR).
 * Merges UUID, numeric, and canonical ids that describe the same deal copy.
 */
export async function planOrphanBookingAnnouncementReconcile(pool: Pool): Promise<ReconcileGroupPreview[]> {
  const ids = await listBookingAnnouncementIds(pool);
  if (!ids.length) return [];

  const [annRows] = await pool.query<any[]>(
    `SELECT id, title, content, timestamp_text, author_name, created_at
     FROM announcements WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  const rows = Array.isArray(annRows) ? annRows : [];
  const annById = new Map(rows.map((r) => [String(r.id), r]));

  const recordIds = ids
    .map((id) => parseLegacyBookingRecordIdFromAnnouncementId(id))
    .filter((n): n is number => n != null);
  const deals = await loadBookingsByIds(recordIds.map(String));
  const dealByRecordId = new Map(deals.map((d) => [String(d.id), d]));

  const monthDeals = await loadThisMonthBookingDeals();
  for (const w of dedupeBookingDealsForFeed(monthDeals).winners) {
    dealByRecordId.set(String(w.id), w);
  }

  type RowMeta = {
    id: string;
    storyKey: string;
    aliasKeys: string[];
    deal?: HallwayMonthBookingDeal;
    row?: any;
  };

  const metas: RowMeta[] = [];
  for (const id of ids) {
    const row = annById.get(id);
    const recordId = parseLegacyBookingRecordIdFromAnnouncementId(id);
    const deal = recordId != null ? dealByRecordId.get(String(recordId)) : undefined;

    const aliasKeys: string[] = [];
    let storyKey = '';

    const leadFromId = leadCollapseKeyFromBookingAnnouncementId(id);
    if (leadFromId) aliasKeys.push(leadFromId);
    if (deal) {
      const leadFromDeal = bookingLeadCollapseKey(deal);
      if (leadFromDeal) aliasKeys.push(leadFromDeal);
      storyKey = bookingStoryKeyFromDeal(deal);
      const custFromDeal = bookingCustomerCollapseKey(
        copyFromDeal(deal).title,
        copyFromDeal(deal).content,
        deal.assign
      );
      if (custFromDeal) aliasKeys.push(custFromDeal);
    }
    if (row) {
      const custKey = bookingCustomerCollapseKey(
        String(row.title || ''),
        String(row.content || ''),
        row.author_name
      );
      if (custKey) aliasKeys.push(custKey);
      storyKey =
        storyKey ||
        bookingStoryKeyFromAnnouncement(
          String(row.title || ''),
          String(row.content || ''),
          row.author_name
        );
    }
    if (storyKey) aliasKeys.push(storyKey);

    const uniqueAliases = [...new Set(aliasKeys.filter(Boolean))];
    if (!uniqueAliases.length) {
      if (!isCanonicalBookingAnnouncementId(id) && !isAliasBookingAnnouncementId(id)) continue;
      uniqueAliases.push(`id:${id}`);
      storyKey = storyKey || `id:${id}`;
    }

    metas.push({ id, storyKey: storyKey || uniqueAliases[0], aliasKeys: uniqueAliases, deal, row });
  }

  /** Union-find: rows that share any alias key (lead / customer / story) merge. */
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) || x;
    if (p !== x) {
      const r = find(p);
      parent.set(x, r);
      return r;
    }
    return x;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  for (const m of metas) parent.set(m.id, m.id);
  const keyOwner = new Map<string, string>();
  for (const m of metas) {
    for (const k of m.aliasKeys) {
      const owner = keyOwner.get(k);
      if (owner) union(m.id, owner);
      else keyOwner.set(k, m.id);
    }
  }

  type GroupAcc = {
    storyKey: string;
    announcementIds: Set<string>;
    deals: HallwayMonthBookingDeal[];
    annRows: any[];
  };
  const groups = new Map<string, GroupAcc>();
  for (const m of metas) {
    const root = find(m.id);
    const acc = groups.get(root) || {
      storyKey: m.storyKey,
      announcementIds: new Set<string>(),
      deals: [],
      annRows: [],
    };
    acc.announcementIds.add(m.id);
    if (m.deal) acc.deals.push(m.deal);
    if (m.row) acc.annRows.push(m.row);
    if (m.storyKey.startsWith('story:')) acc.storyKey = m.storyKey;
    groups.set(root, acc);
  }

  const previews: ReconcileGroupPreview[] = [];
  const rowMeta = rows.map((r) => ({ id: String(r.id), created_at: r.created_at }));

  for (const acc of groups.values()) {
    const announcementIds = [...acc.announcementIds];
    const canonicalAnnouncementId = pickCanonicalAnnouncementIdForGroup(
      acc.storyKey,
      announcementIds,
      rowMeta
    );
    const legacyAnnouncementIds = announcementIds.filter((aid) => aid !== canonicalAnnouncementId);
    const onlySelf =
      announcementIds.length === 1 && announcementIds[0] === canonicalAnnouncementId;
    if (onlySelf && isCanonicalBookingAnnouncementId(canonicalAnnouncementId)) continue;

    const needsMerge =
      legacyAnnouncementIds.length > 0 ||
      (announcementIds.length === 1 &&
        isAliasBookingAnnouncementId(announcementIds[0]) &&
        announcementIds[0] !== canonicalAnnouncementId);

    if (!needsMerge && legacyAnnouncementIds.length === 0) continue;

    const dedupedDeals = dedupeBookingDealsForFeed(acc.deals);
    const winner = dedupedDeals.winners[0];
    let canonicalKey = acc.storyKey;
    if (winner) {
      canonicalKey = bookingCanonicalKey({
        leadId: winner.leadId,
        leadType: winner.leadType,
        listingDateYmd: winner.listingDate,
        assign: winner.assign,
        customerName: winner.customerName,
        dealValueInr: winner.dealValue,
      });
    }

    previews.push({
      canonicalAnnouncementId,
      canonicalKey,
      storyKey: acc.storyKey,
      legacyAnnouncementIds: announcementIds.filter((aid) => aid !== canonicalAnnouncementId),
      winnerBookingId: winner?.id ?? null,
      titleSample: winner
        ? copyFromDeal(winner).title
        : String(acc.annRows[0]?.title || canonicalAnnouncementId),
    });
  }
  return previews;
}

export async function runOrphanBookingAnnouncementReconcile(
  pool: Pool,
  options?: { dryRun?: boolean; limit?: number }
): Promise<{ merged: number; previews: ReconcileGroupPreview[] }> {
  const previews = await planOrphanBookingAnnouncementReconcile(pool);
  const limit = options?.limit ?? 50;
  const slice = previews.slice(0, limit);

  if (options?.dryRun) {
    return { merged: 0, previews: slice };
  }

  let merged = 0;
  for (const p of slice) {
    let winnerCopy: BookingWinnerCopy;
    if (p.winnerBookingId) {
      const [deal] = await loadBookingsByIds([p.winnerBookingId]);
      winnerCopy = deal ? copyFromDeal(deal) : { title: p.titleSample, content: p.titleSample };
    } else {
      const sortedIds = [...p.legacyAnnouncementIds, p.canonicalAnnouncementId];
      let bestRow: any = null;
      for (const aid of sortedIds) {
        const [rows] = await pool.query<any[]>(
          `SELECT title, content, timestamp_text, author_name, created_at FROM announcements WHERE id = ? LIMIT 1`,
          [aid]
        );
        const row = rows[0];
        if (!row) continue;
        if (
          !bestRow ||
          new Date(row.created_at).getTime() > new Date(bestRow.created_at).getTime()
        ) {
          bestRow = row;
        }
      }
      winnerCopy = bestRow
        ? copyFromAnnouncementRow(bestRow)
        : { title: p.titleSample, content: '' };
    }

    const allLegacy = [
      ...new Set([
        ...p.legacyAnnouncementIds,
        ...p.legacyAnnouncementIds.map((lid) => {
          const rid = parseLegacyBookingRecordIdFromAnnouncementId(lid);
          return rid != null ? legacyBookingAnnouncementId(rid) : lid;
        }),
      ]),
    ].filter((id) => id !== p.canonicalAnnouncementId);

    if (!allLegacy.length) continue;

    await mergeBookingAnnouncementAliases(pool, p.canonicalAnnouncementId, allLegacy, winnerCopy);
    merged += 1;
  }
  return { merged, previews: slice };
}