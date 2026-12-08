'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, X } from 'lucide-react';
import { formatCampaignScheduleLine } from '@/lib/campaignSchedule';
import type { HallwayCampaign } from '@/types';

type Props = {
  open: boolean;
  campaigns: HallwayCampaign[];
  initialIndex: number;
  onClose: () => void;
};

function CampaignHeroVisual({ c }: { c: HallwayCampaign }) {
  const title = c.title.trim() || 'Campaign title';
  if (c.imageUrl) {
    return (
      <img
        src={c.imageUrl}
        alt={title}
        className="campaign-cf-hero shadow-2xl"
        draggable={false}
      />
    );
  }
  return (
    <div
      className="campaign-cf-hero flex aspect-video w-[min(84vw,960px)] max-w-full items-end bg-gradient-to-br from-[#EF0101] to-[#7a0000] p-6"
      style={{ maxHeight: 'min(68vh, 720px)' }}
    >
      <div className="max-w-[70%] text-white drop-shadow-lg">
        <p className="text-2xl font-extrabold leading-tight sm:text-3xl">{title}</p>
        {c.subtitle ? (
          <p className="mt-2 text-sm font-semibold opacity-90">{c.subtitle}</p>
        ) : null}
      </div>
    </div>
  );
}

export default function CampaignCoverFlowViewer({
  open,
  campaigns,
  initialIndex,
  onClose,
}: Props) {
  const [index, setIndex] = useState(initialIndex);
  const swipeRef = useRef<number | null>(null);
  const debounceSwipe = useRef(0);

  const count = campaigns.length;
  const safeIndex = count > 0 ? ((index % count) + count) % count : 0;
  const current = campaigns[safeIndex];

  useEffect(() => {
    if (open) setIndex(initialIndex);
  }, [open, initialIndex]);

  const step = useCallback(
    (delta: number) => {
      if (count <= 1) return;
      setIndex((i) => (i + delta + count) % count);
    },
    [count]
  );

  const goTo = useCallback(
    (i: number) => {
      if (i < 0 || i >= count) return;
      setIndex(i);
    },
    [count]
  );

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, step]);

  if (!open || !current || typeof document === 'undefined') return null;

  const schedule = formatCampaignScheduleLine(current.endsAt, current.audience);
  const title = current.title.trim() || 'Campaign title';

  return createPortal(
    <div
      className="fixed inset-0 z-[80] text-white"
      role="dialog"
      aria-modal
      aria-label="Campaign viewer"
    >
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/80"
        aria-label="Close"
        onClick={onClose}
      />
      <div
        className="campaign-cf-stage z-10"
        onPointerDown={(e) => {
          swipeRef.current = e.clientX;
        }}
        onPointerUp={(e) => {
          if (swipeRef.current === null) return;
          const dx = e.clientX - swipeRef.current;
          swipeRef.current = null;
          if (Math.abs(dx) > 50) {
            debounceSwipe.current = Date.now();
            step(dx < 0 ? 1 : -1);
          }
        }}
      >
        {campaigns.map((c, i) => {
          const offset = i - safeIndex;
          const abs = Math.abs(offset);
          const far = abs > 2;
          return (
            <div
              key={c.id}
              className={`campaign-cf-item pointer-events-auto ${far ? 'campaign-cf-far' : ''}`}
              style={
                {
                  '--cf-o': offset,
                  '--cf-a': abs,
                } as React.CSSProperties
              }
              onClick={() => {
                if (Date.now() - debounceSwipe.current < 400) return;
                if (i !== safeIndex) goTo(i);
              }}
            >
              <CampaignHeroVisual c={c} />
            </div>
          );
        })}
      </div>

      <div className="pointer-events-none absolute bottom-[4.5vh] left-0 right-0 flex flex-col items-center gap-2.5 px-4">
        <div className="pointer-events-auto text-center">
          <p className="text-base font-bold">{title}</p>
          <p className="text-[12.5px] text-slate-300">{schedule}</p>
          {current.subtitle.trim() ? (
            <p className="mt-1 max-w-md text-xs text-slate-400">{current.subtitle}</p>
          ) : null}
          {current.buttonLink ? (
            <a
              href={current.buttonLink}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white hover:bg-brand-hover"
            >
              Open link
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </div>
        {count > 1 ? (
          <div className="flex gap-1.5">
            {campaigns.map((c, i) => (
              <button
                key={c.id}
                type="button"
                aria-label={`Go to campaign ${i + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  i === safeIndex ? 'w-5 bg-white' : 'w-1.5 bg-white/35'
                }`}
                onClick={() => goTo(i)}
              />
            ))}
          </div>
        ) : null}
      </div>

      <p className="absolute left-5 top-6 z-[6] text-xs font-bold text-slate-300">
        {safeIndex + 1} / {count}
      </p>

      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 z-[6] flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/30"
        aria-label="Close"
      >
        <X className="h-5 w-5" />
      </button>

      {count > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous campaign"
            className="absolute left-4 top-1/2 z-[6] flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/30"
            onClick={() => step(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next campaign"
            className="absolute right-4 top-1/2 z-[6] flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/30"
            onClick={() => step(1)}
          >
            ›
          </button>
        </>
      )}

    </div>,
    document.body
  );
}