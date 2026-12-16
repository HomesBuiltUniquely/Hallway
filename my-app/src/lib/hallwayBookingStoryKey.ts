import { createHash } from 'node:crypto';
import { parseAmountFromText } from './crmAnnouncementsGenerator';
import type { HallwayMonthBookingDeal } from './hallwayBookingFeedFromCrm';

export function extractCustomerFromBookingContent(content: string): string {
  const text = String(content || '');
  const m =
    text.match(/(?:closed|booked)\s+([^'(\n]+?)'s home/i) ||
    text.match(/(?:closed|booked)\s+(.+?)(?:'s|\s+home)/i);
  return m ? m[1].trim() : '';
}

function normPerson(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
}

function normLeadType(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
}

/** Collapse re-entries and stale UUID rows for the same rep + customer (amount may drift). */
export function bookingCustomerCollapseKey(
  title: string,
  content: string,
  authorName?: string | null
): string {
  const rep = bookingRepFromAnnouncement(title, content, authorName);
  const customer = normPerson(extractCustomerFromBookingContent(content));
  if (!rep || !customer) return '';
  return `cust:${rep}|${customer}`;
}

export function bookingCustomerCollapseKeyFromDeal(d: HallwayMonthBookingDeal): string {
  const rep = normPerson(d.assign);
  const customer = normPerson(d.customerName);
  if (!rep || !customer) return '';
  return `cust:${rep}|${customer}`;
}

export function bookingLeadCollapseKey(d: HallwayMonthBookingDeal): string {
  const leadId = Number(d.leadId);
  const leadType = normLeadType(d.leadType);
  if (!Number.isFinite(leadId) || leadId <= 0 || !leadType) return '';
  return `lead:${leadType}:${leadId}`;
}

/** Rep from author, title, or leading content before branch parenthesis. */
export function bookingRepFromAnnouncement(
  title: string,
  content: string,
  authorName?: string | null
): string {
  const author = String(authorName || '').trim();
  if (author) return normPerson(author);
  const tm = String(title || '').match(/(?:Big one closed|New booking)\s*—\s*(.+)$/i);
  if (tm) return normPerson(tm[1]);
  const cm = String(content || '').match(/^([^(]+?)\s*\(/);
  if (cm) return normPerson(cm[1]);
  return '';
}

/**
 * Stable id for the same recognised deal story (rep + customer + INR).
 * Ignores recognition date and CRM row id so re-entries and UUID duplicates collapse.
 */
export function bookingStoryKeyFromAnnouncement(
  title: string,
  content: string,
  authorName?: string | null
): string {
  const parsed = parseAmountFromText(`${title} ${content}`);
  const inr = Math.round(parsed.valueInr);
  const rep = bookingRepFromAnnouncement(title, content, authorName);
  const customer = normPerson(extractCustomerFromBookingContent(content));
  if (!inr || !rep) return '';
  const fp = `${rep}|${customer}|${inr}`;
  const hash = createHash('sha256').update(fp).digest('hex').slice(0, 20);
  return `story:${hash}`;
}

export function bookingStoryKeyFromDeal(d: HallwayMonthBookingDeal): string {
  const rep = d.assign || 'Sales';
  const customer = d.customerName || '';
  const home = customer ? `${customer}'s home` : 'a home';
  const amount = `₹${(Number(d.dealValue) / 100_000).toFixed(2)}L`;
  const big = Number(d.dealValue) >= 1_000_000;
  const content = big
    ? `${rep} closed ${home} for ${amount}.`
    : `${rep} booked ${home} for ${amount}.`;
  const title = big ? `Big one closed — ${rep}` : `New booking — ${rep}`;
  return bookingStoryKeyFromAnnouncement(title, content, rep);
}