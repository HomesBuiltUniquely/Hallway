'use client';

import React, { useMemo } from 'react';
import { KeyRound, Trophy, Target, Megaphone } from 'lucide-react';
import { FeedPost } from '../../types/index';
import { useApp } from '../../context/AppContext';
import {
  cleanPostContent,
  formatRelativeTime,
  getYesterdayYmd,
  istYmd,
} from '../../lib/hallwayDisplay';
import { canDeleteAnnouncement } from '../../lib/permissions';
import FeedCardEngagement from './FeedCardEngagement';

type CardKind = 'booking' | 'performer' | 'quota' | 'announcement';

function resolveKind(post: FeedPost): CardKind {
  if (post.type === 'booking') return 'booking';
  if (post.type === 'performer') return 'performer';
  if (post.type === 'quota') return 'quota';
  return 'announcement';
}

function categoryMeta(
  kind: CardKind,
  post: FeedPost
): { label: string; colorClass: string; railBg: string } {
  switch (kind) {
    case 'booking':
      return {
        label: post.id.startsWith('crm-booking-token-') ? 'Tokens' : 'Deals & Bookings',
        colorClass: 'text-emerald-600 dark:text-emerald-400',
        railBg: 'bg-emerald-50/70 dark:bg-emerald-950/20',
      };
    case 'performer':
      return {
        label: post.id.startsWith('crm-weekly-top-')
          ? 'Top Performers — Weekly'
          : post.id.startsWith('crm-monthly-top-')
            ? 'Top Performers — This month'
            : 'Top Performers',
        colorClass: 'text-[#C88A3E] dark:text-accent-gold',
        railBg: 'bg-amber-50/70 dark:bg-amber-950/20',
      };
    case 'quota':
      return {
        label: 'Milestones & Targets',
        colorClass: 'text-[#2E7DAB] dark:text-accent-cyan',
        railBg: 'bg-sky-50/70 dark:bg-sky-950/20',
      };
    default:
      return {
        label: 'Company Broadcasts',
        colorClass: 'text-brand',
        railBg: 'bg-surface-muted/80 dark:bg-surface-muted/40',
      };
  }
}

function extractMetric(post: FeedPost, kind: CardKind): { value: string; unit: string } {
  const name = post.author?.name?.trim();
  const amount = post.quoteFormatted?.trim();
  if (name && amount && kind !== 'announcement') {
    return { value: name, unit: amount };
  }

  const text = `${post.title || ''} ${post.content || ''}`;

  if (kind === 'quota' && post.quotaProgress) {
    return {
      value: `${Math.round(Number(post.quotaProgress.percentage) || 0)}%`,
      unit: 'of monthly target',
    };
  }

  const money = text.match(/(₹\s*[\d.,]+\s*(?:Cr|L|Lakhs?|Crores?)?)/i);
  if (money) {
    const cleaned = money[1]
      .replace(/\s+/g, '')
      .replace(/Lakhs?/i, 'L')
      .replace(/Crores?/i, 'Cr');
    if (kind === 'booking') {
      return {
        value: cleaned,
        unit: post.id.startsWith('crm-booking-token-') ? 'token issued' : 'deal closed',
      };
    }
    if (kind === 'performer') {
      return {
        value: cleaned,
        unit:
          post.id.startsWith('crm-weekly-top-')
            ? post.timestamp || 'top week'
            : 'this month',
      };
    }
    return { value: cleaned, unit: 'booked' };
  }

  const pct = text.match(/(\d+(?:\.\d+)?%)/);
  if (pct) {
    return {
      value: pct[1],
      unit: kind === 'quota' ? 'of monthly target' : 'conversion',
    };
  }

  if (kind === 'booking') return { value: 'NEW', unit: 'home booked' };
  if (kind === 'performer') return { value: '#1', unit: 'on the board' };
  if (kind === 'quota') return { value: '—', unit: 'of monthly target' };
  return { value: 'HUB', unit: 'broadcast' };
}

function boostMeta(kind: CardKind) {
  if (kind === 'booking') return { Icon: KeyRound, tone: 'text-accent-gold' };
  if (kind === 'performer') return { Icon: Trophy, tone: 'text-accent-gold' };
  if (kind === 'quota') return { Icon: Target, tone: 'text-accent-cyan' };
  return { Icon: Megaphone, tone: 'text-brand' };
}

function RailBgMotion({ kind }: { kind: CardKind }) {
  const { Icon, tone } = boostMeta(kind);
  return (
    <div className={`hub-rail-bg-motion ${tone}`} aria-hidden>
      <Icon className="hub-rail-bg-motion__icon" strokeWidth={1.25} />
    </div>
  );
}

function TitleBoost({ kind }: { kind: CardKind }) {
  const { Icon, tone } = boostMeta(kind);
  return (
    <span className={`hub-title-boost ${tone}`} aria-hidden>
      <Icon className="hub-title-boost__icon" strokeWidth={2.4} />
    </span>
  );
}

function formatRecognitionDayLabel(ymd: string): string {
  if (ymd === istYmd()) return 'Today';
  if (ymd === getYesterdayYmd()) return 'Yesterday';
  const when = new Date(`${ymd}T12:00:00+05:30`);
  if (Number.isNaN(when.getTime())) return ymd;
  return when.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

/** CRM booking recognition day (YYYY-MM-DD) from timestamp_text — not Hallway ingest time. */
function bookingRecognitionYmd(post: FeedPost): string {
  const ts = String(post.timestamp || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(ts)) return ts.slice(0, 10);
  if (post.createdAt) {
    const when = new Date(post.createdAt);
    if (!Number.isNaN(when.getTime())) return istYmd(when);
  }
  return '';
}

function bookingRecognitionInstant(post: FeedPost): string | null {
  const ymd = bookingRecognitionYmd(post);
  if (!ymd) return post.createdAt || null;
  // Recognition is date-only in CRM; noon IST avoids “Just now” / wrong clock lies.
  return `${ymd}T12:00:00+05:30`;
}

function hallwayDayLabel(dateInput?: string | Date | null): string {
  if (!dateInput) return formatRelativeTime(dateInput);
  const when = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(when.getTime())) return formatRelativeTime(dateInput);
  return formatRecognitionDayLabel(istYmd(when));
}

function cardTime(post: FeedPost): string {
  if (post.id.startsWith('crm-weekly-top-')) {
    const ts = String(post.timestamp || '').trim();
    if (ts) return ts;
    return 'Weekly';
  }
  if (post.id.startsWith('crm-monthly-top-') || post.id.startsWith('crm-month-milestone-')) {
    return 'This month';
  }
  if (post.id.startsWith('crm-booking-')) {
    const ymd = bookingRecognitionYmd(post);
    if (ymd) return formatRecognitionDayLabel(ymd);
    return hallwayDayLabel(post.createdAt);
  }
  return formatRelativeTime(post.createdAt || post.timestamp);
}

/** Footer: relative age from real event time — never Hallway first-seen clock (9:54 am lies). */
function footerRelativeTime(post: FeedPost): string | null {
  if (post.id.startsWith('crm-weekly-top-') || post.id.startsWith('crm-monthly-top-') || post.id.startsWith('crm-month-milestone-')) {
    return null;
  }
  if (post.id.startsWith('crm-booking-')) {
    const instant = bookingRecognitionInstant(post);
    return instant ? formatRelativeTime(instant) : null;
  }
  if (!post.createdAt) return null;
  return formatRelativeTime(post.createdAt);
}

export default function HubLiveFeedCard({ post }: { post: FeedPost }) {
  const { currentUser, addReaction, addComment, likeComment, deleteAnnouncement, deleteComment } =
    useApp();

  const kind = resolveKind(post);
  const category = categoryMeta(kind, post);
  const metric = useMemo(() => extractMetric(post, kind), [post, kind]);

  const displayTitle = useMemo(
    () =>
      (post.title || '')
        .replace(/^(?:🚀|🔨|💰|🎯|🏆|🏅|🎖️|⚡|🔥|📢|📖|✨)\s*/u, '')
        .trim(),
    [post.title]
  );

  const relativeTime = useMemo(() => cardTime(post), [post]);

  const footerClock = useMemo(() => footerRelativeTime(post), [post]);

  const footerClockAria = useMemo(() => {
    const isBooking = post.id.startsWith('crm-booking-');
    const instant = isBooking ? bookingRecognitionInstant(post) : post.createdAt;
    if (!instant) return undefined;
    const when = new Date(instant);
    if (Number.isNaN(when.getTime())) return undefined;
    return when.toLocaleString(
      'en-IN',
      isBooking
        ? { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }
        : { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }
    );
  }, [post]);

  return (
    <article className="relative isolate w-full shrink-0 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800/90 dark:bg-panel">
      <div className="grid grid-cols-1 md:grid-cols-[11rem_minmax(0,1fr)]">
        <aside
          className={`relative overflow-hidden border-b border-slate-100 px-4 py-4 md:border-b-0 md:border-r dark:border-slate-800 ${category.railBg}`}
        >
          <RailBgMotion kind={kind} />
          <div className="relative z-10">
            <p
              className={`flex items-center text-[13px] font-semibold leading-tight ${category.colorClass}`}
            >
              <TitleBoost kind={kind} />
              <span>{category.label}</span>
            </p>
            <p className="mt-0.5 text-xs text-slate-400">{relativeTime}</p>
            <p className="mt-3 break-words text-[19.6px] font-black leading-tight tracking-tight text-slate-900 dark:text-white">
              {metric.value}
            </p>
            <p
              className={`mt-1.5 text-sm font-bold leading-snug ${
                metric.unit.trim().startsWith('₹')
                  ? category.colorClass
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {metric.unit}
            </p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col bg-white px-4 py-4 md:px-5 dark:bg-panel">
          <h3 className="text-[15px] font-bold leading-snug tracking-tight text-slate-900 sm:text-base dark:text-white">
            {displayTitle}
          </h3>
          {post.honorBadges && post.honorBadges.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {post.honorBadges.map((badge) => (
                <span
                  key={badge}
                  className="inline-flex items-center rounded-full border border-amber-200/90 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100"
                >
                  {badge}
                </span>
              ))}
            </div>
          ) : null}
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {cleanPostContent(post.content)}
          </p>

          <FeedCardEngagement
            post={post}
            currentUser={currentUser}
            footerClock={footerClock}
            footerClockAria={footerClockAria}
            canDeletePost={canDeleteAnnouncement(post, currentUser)}
            onDeletePost={() => {
              if (window.confirm(`Delete "${post.title}"?`)) {
                void deleteAnnouncement(post.id);
              }
            }}
            addReaction={addReaction}
            addComment={addComment}
            likeComment={likeComment}
            deleteComment={deleteComment}
          />
        </div>
      </div>
    </article>
  );
}
