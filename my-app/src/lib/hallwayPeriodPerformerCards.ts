import type { Pool } from 'mysql2/promise';
import { parseAmountFromText } from './crmAnnouncementsGenerator';
import { ensureHallwaySchema } from './db';
import { createdAtIsoFromDbValue } from './hallwayFeedSort';

export type PeriodPerformerFeedItem = {
  id: string;
  type: 'performer' | 'quota';
  registerKind: 'weekly' | 'monthly' | 'milestone';
  title: string;
  content: string;
  quoteFormatted: string;
  timestamp: string;
  createdAt?: string;
  author: { name: string; avatar: null; team: string };
  department: string;
  rawBooking: {
    bookingId: string;
    quoteAmount: number;
    customerName: string;
    bookingDoneDate: string;
    listingType: 'booking';
  };
};

/**
 * Once a weekly/monthly/milestone card is written to announcements, that row is the
 * immutable Hallway record for the period (winner + copy). Live CRM tallies must not
 * replace it on later feed builds.
 */
export async function loadPersistedPeriodPerformerCard(
  pool: Pool,
  id: string
): Promise<PeriodPerformerFeedItem | null> {
  const cardId = String(id || '').trim();
  if (!cardId) return null;
  await ensureHallwaySchema();
  const [rows] = await pool.query<any[]>(
    `SELECT id, type, title, content, timestamp_text, author_name, author_team, department,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall
     FROM announcements WHERE id = ? LIMIT 1`,
    [cardId]
  );
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row?.id) return null;

  const content = String(row.content || '');
  const parsed = parseAmountFromText(`${row.title || ''} ${content}`);
  const authorName = String(row.author_name || '').trim() || 'Sales';
  const team = String(row.author_team || '').trim() || 'Sales Hub';
  const timestamp = String(row.timestamp_text || '').trim() || 'Live';
  const title = String(row.title || '').trim() || 'Top Performer';

  let registerKind: PeriodPerformerFeedItem['registerKind'] = 'weekly';
  let type: PeriodPerformerFeedItem['type'] = 'performer';
  let bookingId = cardId;
  let bookingDoneDate = '';

  if (cardId.startsWith('crm-weekly-top-')) {
    registerKind = 'weekly';
    type = 'performer';
    bookingId = cardId.slice('crm-weekly-top-'.length);
    bookingDoneDate = bookingId;
  } else if (cardId.startsWith('crm-monthly-top-')) {
    registerKind = 'monthly';
    type = 'performer';
    bookingId = cardId.slice('crm-monthly-top-'.length);
    bookingDoneDate = `${bookingId}-01`;
  } else if (cardId.startsWith('crm-month-milestone-')) {
    registerKind = 'milestone';
    type = 'quota';
    bookingId = cardId.slice('crm-month-milestone-'.length);
    bookingDoneDate = `${bookingId}-01`;
  } else {
    return null;
  }

  const createdAt = row.created_at_wall
    ? createdAtIsoFromDbValue(row.created_at_wall)
    : undefined;

  return {
    id: cardId,
    type,
    registerKind,
    title,
    content,
    quoteFormatted: parsed.formatted || '₹0',
    timestamp,
    createdAt,
    author: { name: authorName, avatar: null, team },
    department: String(row.department || 'Sales'),
    rawBooking: {
      bookingId,
      quoteAmount: parsed.valueInr || 0,
      customerName: authorName,
      bookingDoneDate,
      listingType: 'booking',
    },
  };
}