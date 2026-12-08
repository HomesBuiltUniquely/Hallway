'use client';

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { HallwayCampaign } from '@/types';

type Props = {
  campaigns: HallwayCampaign[];
  /** Hide title / schedule caption under the frame. */
  hideDetails?: boolean;
  onOpenCampaign?: (index: number) => void;
};

const DRAG_CLICK_PX = 8;

/**
 * Finger / trackpad horizontal peek carousel.
 * No arrow chrome or dots — slides move only via horizontal scroll / drag.
 */
export default function CampaignPeekCarousel({
  campaigns,
  hideDetails = true,
  onOpenCampaign,
}: Props) {
  const n = campaigns.length;
  const [index, setIndex] = useState(0);
  const [failedIds, setFailedIds] = useState<Record<string, true>>({});
  const frameRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startScroll: number;
    moved: boolean;
    capturing: boolean;
  } | null>(null);
  const ignoreClickUntil = useRef(0);
  const scrollRaf = useRef(0);

  const safeIndex = n > 0 ? ((index % n) + n) % n : 0;
  const current = campaigns[safeIndex];
  const multi = n > 1;

  const nearestIndex = useCallback(() => {
    const frame = frameRef.current;
    if (!frame || n === 0) return 0;
    const mid = frame.scrollLeft + frame.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const el = slideRefs.current[i];
      if (!el) continue;
      const center = el.offsetLeft + el.offsetWidth / 2;
      const d = Math.abs(center - mid);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }, [n]);

  const syncIndexFromScroll = useCallback(() => {
    const next = nearestIndex();
    setIndex((prev) => (prev === next ? prev : next));
  }, [nearestIndex]);

  const scrollToIndex = useCallback(
    (i: number, behavior: ScrollBehavior = 'smooth') => {
      const frame = frameRef.current;
      const slide = slideRefs.current[((i % Math.max(n, 1)) + n) % Math.max(n, 1)];
      if (!frame || !slide || n <= 0) return;
      const left = slide.offsetLeft + slide.offsetWidth / 2 - frame.clientWidth / 2;
      frame.scrollTo({ left: Math.max(0, left), behavior });
      setIndex(((i % n) + n) % n);
    },
    [n]
  );

  const campaignKey = campaigns.map((c) => c.id + c.imageUrl).join('|');
  const campaignIds = campaigns.map((c) => c.id).join('|');

  useEffect(() => {
    setFailedIds({});
  }, [campaignKey]);

  /** Side padding so first/last slides can snap to center (peek edges). */
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const first = slideRefs.current[0];
    if (!frame || !first) return;
    const pad = Math.max(0, (frame.clientWidth - first.offsetWidth) / 2);
    frame.style.setProperty('--peek-pad', `${pad}px`);
  }, [n, campaignKey]);

  useLayoutEffect(() => {
    scrollToIndex(0, 'auto');
  }, [campaignIds, scrollToIndex]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const onResize = () => {
      const first = slideRefs.current[0];
      if (first) {
        const pad = Math.max(0, (frame.clientWidth - first.offsetWidth) / 2);
        frame.style.setProperty('--peek-pad', `${pad}px`);
      }
      scrollToIndex(safeIndex, 'auto');
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(frame);
    window.addEventListener('resize', onResize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [safeIndex, scrollToIndex]);

  useEffect(() => {
    if (safeIndex >= n && n > 0) {
      setIndex(0);
      scrollToIndex(0, 'auto');
    }
  }, [n, safeIndex, scrollToIndex]);

  const onSlideClick = (i: number) => {
    if (Date.now() < ignoreClickUntil.current) return;
    if (i === safeIndex) {
      onOpenCampaign?.(i);
      return;
    }
    scrollToIndex(i);
  };

  if (n === 0 || !current) return null;

  return (
    <div className="campaign-peek w-full" data-nodetails={hideDetails ? '' : undefined}>
      <div
        ref={frameRef}
        className="campaign-peek-frame"
        role="region"
        aria-roledescription="carousel"
        aria-label="Active campaigns"
        tabIndex={0}
        onScroll={() => {
          if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current);
          scrollRaf.current = requestAnimationFrame(syncIndexFromScroll);
        }}
        onKeyDown={(e) => {
          if (!multi) return;
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            scrollToIndex(safeIndex - 1);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            scrollToIndex(safeIndex + 1);
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenCampaign?.(safeIndex);
          }
        }}
        onPointerDown={(e) => {
          if (!multi || e.button !== 0) return;
          // Touch / pen scroll natively. Mouse drag only after a real move —
          // never capture on down, or the slide click (cover-flow) is eaten.
          if (e.pointerType === 'touch') return;
          const frame = frameRef.current;
          if (!frame) return;
          drag.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startScroll: frame.scrollLeft,
            moved: false,
            capturing: false,
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const frame = frameRef.current;
          if (!d || d.pointerId !== e.pointerId || !frame) return;
          const dx = e.clientX - d.startX;
          if (!d.moved && Math.abs(dx) <= DRAG_CLICK_PX) return;
          d.moved = true;
          if (!d.capturing) {
            d.capturing = true;
            try {
              frame.setPointerCapture(e.pointerId);
            } catch {
              /* ignore */
            }
          }
          frame.scrollLeft = d.startScroll - dx;
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (!d || d.pointerId !== e.pointerId) return;
          drag.current = null;
          if (d.capturing) {
            try {
              frameRef.current?.releasePointerCapture(e.pointerId);
            } catch {
              /* already released */
            }
          }
          if (d.moved) {
            // Suppress the synthetic click that follows a drag; keep tap→viewer.
            ignoreClickUntil.current = Date.now() + 350;
            scrollToIndex(nearestIndex());
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <div className="campaign-peek-track">
          {campaigns.map((c, i) => {
            const on = i === safeIndex;
            const title = c.title.trim() || 'Campaign';
            const src = c.imageUrl.trim();
            const showImage = Boolean(src) && !failedIds[c.id];
            return (
              <button
                key={c.id}
                type="button"
                ref={(el) => {
                  slideRefs.current[i] = el;
                }}
                className={`campaign-peek-slide${on ? ' is-on' : ''}`}
                role="group"
                aria-roledescription="slide"
                aria-label={on ? `Open campaign: ${title}` : `Show campaign ${i + 1}: ${title}`}
                onClick={() => onSlideClick(i)}
              >
                {showImage ? (
                  <>
                    {/* Same creative, blurred + cover — fills gutters behind Live / letterbox */}
                    <img
                      src={src}
                      alt=""
                      aria-hidden
                      className="campaign-peek-blur"
                      draggable={false}
                    />
                    <img
                      src={src}
                      alt={title}
                      className="campaign-peek-fg"
                      draggable={false}
                      onError={() =>
                        setFailedIds((prev) => (prev[c.id] ? prev : { ...prev, [c.id]: true }))
                      }
                      onLoad={() => {
                        const frame = frameRef.current;
                        const first = slideRefs.current[0];
                        if (frame && first) {
                          const pad = Math.max(0, (frame.clientWidth - first.offsetWidth) / 2);
                          frame.style.setProperty('--peek-pad', `${pad}px`);
                        }
                        if (i === safeIndex) scrollToIndex(safeIndex, 'auto');
                      }}
                    />
                  </>
                ) : (
                  <span className="campaign-peek-fallback">
                    <span className="line-clamp-3 px-2 text-center text-sm font-extrabold text-white">
                      {title}
                    </span>
                  </span>
                )}
                <span className="campaign-peek-badge">Live</span>
              </button>
            );
          })}
        </div>
      </div>

      {!hideDetails && (
        <div className="mt-2 min-h-[32px] text-center">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            {current.title.trim() || 'Campaign'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            <span className="font-bold text-brand">Live</span>
            {current.endsAt ? ` · Until ${current.endsAt.slice(0, 10)}` : ''}
            {current.audience ? ` · ${current.audience}` : ''}
          </p>
        </div>
      )}

      <div className="sr-only" aria-live="polite">
        Campaign {safeIndex + 1} of {n}: {current.title.trim() || 'Campaign'}
      </div>
    </div>
  );
}
