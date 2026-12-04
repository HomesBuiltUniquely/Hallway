'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CELEBRATION_HTTP_FALLBACK_MAX_MS,
  CELEBRATION_HTTP_FALLBACK_MS,
  CELEBRATION_LEADER_STALE_MS,
} from '@/lib/celebrationRealtime';
import {
  createCelebrationCoordinator,
  pingHallwayCelebrationPrimary,
} from '@/lib/celebrationCoordinator';
import {
  setCelebrationSurface,
  shouldRunCelebrationConsumer,
} from '@/lib/celebrationSurface';

/** Readable time for name + amount; extended further if the audio is longer. */
export const CELEBRATION_VISIBLE_MS = 8000;

/**
 * Drop your celebration sound here (Hallway public folder):
 *   my-app/public/celebrations/booking-done.mp3
 * Served at: /celebrations/booking-done.mp3
 * CRM / Design load the same file from the Hallway origin.
 */
export const CELEBRATION_SOUND_PATH = '/celebrations/booking-done.mp3';
export const CELEBRATION_MAX_POPUPS = 3;
const CELEBRATION_SHOWN_CHANNEL = 'hw-cele-shown-v2';

function celebrationSoundOn(): boolean {
  const raw = String(process.env.NEXT_PUBLIC_CELEBRATION_SOUND_ENABLED || '')
    .trim()
    .toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

type DeliveryPayload = {
  events: CelebrationEvent[];
  overflowCount?: number;
  heldBackIds?: string[];
};

function parseDeliveryPayload(raw: unknown): DeliveryPayload {
  if (Array.isArray(raw)) return { events: raw as CelebrationEvent[] };
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    return {
      events: Array.isArray(o.events) ? (o.events as CelebrationEvent[]) : [],
      overflowCount: typeof o.overflowCount === 'number' ? o.overflowCount : 0,
      heldBackIds: Array.isArray(o.heldBackIds) ? o.heldBackIds.map(String) : [],
    };
  }
  return { events: [] };
}

type CelebrationEvent = {
  id: string;
  celebrationType: 'new_booking' | 'big_one' | 'spot_closure' | string;
  typeLabel: string;
  salespersonName: string;
  branchName: string;
  customerName: string;
  quoteFormatted: string;
  announcementId: string;
};

type Props = {
  apiBase: string;
  viewerKey: string;
  /** Extra identity keys (email, username, user id, display name) so one receipt covers all modules. */
  viewerAliases?: string[];
  viewerName: string;
  viewerRole?: string;
  placement: 'center' | 'corner';
  celebrationSurface?: 'hallway' | 'crm' | 'design';
  enabled?: boolean;
};

function hallwayOrigin(apiBase: string): string {
  return apiBase.replace(/\/$/, '');
}

function uniqueKeys(...parts: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const key = String(part || '')
      .trim()
      .toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export default function BookingCelebration({
  apiBase,
  viewerKey,
  viewerAliases = [],
  viewerName,
  placement,
  celebrationSurface,
  enabled = true,
}: Props) {
  const surface =
    celebrationSurface || (placement === 'center' ? 'hallway' : 'crm');
  const [queue, setQueue] = useState<CelebrationEvent[]>([]);
  const [overflowSummary, setOverflowSummary] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [congratsState, setCongratsState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [visibleMs, setVisibleMs] = useState(CELEBRATION_VISIBLE_MS);
  const [isLeaderTab, setIsLeaderTab] = useState(false);
  const [coordinatorLeader, setCoordinatorLeader] = useState(false);
  const [cardReady, setCardReady] = useState(false);
  const [tabVisible, setTabVisible] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'visible'
  );
  const tabId = useRef(`tab-${Math.random().toString(36).slice(2)}`);
  const leader = useRef(false);
  const claimedIds = useRef<Set<string>>(new Set());
  const heldBackIdsRef = useRef<string[]>([]);
  const burstSoundPlayedRef = useRef(false);
  const shownChannelRef = useRef<BroadcastChannel | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioPlayedRef = useRef(false);
  const audioPendingRef = useRef(false);
  const current = queue[0] || null;

  const identityKeys = useMemo(
    () => uniqueKeys(viewerKey, ...viewerAliases),
    [viewerKey, viewerAliases]
  );
  const viewerQuery = identityKeys.join(',');

  const enqueue = useCallback((incoming: CelebrationEvent[]) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    setQueue((prev) => {
      const ids = new Set(prev.map((item) => item.id));
      const next = [...prev];
      for (const event of incoming) {
        if (!event?.id || ids.has(event.id) || claimedIds.current.has(event.id)) continue;
        ids.add(event.id);
        next.push(event);
      }
      return next.slice(0, CELEBRATION_MAX_POPUPS);
    });
  }, []);

  const broadcastShown = useCallback((eventId: string) => {
    try {
      shownChannelRef.current?.postMessage({ type: 'shown', id: eventId });
    } catch {
      /* ignore */
    }
  }, []);

  const applyDelivery = useCallback(
    (payload: DeliveryPayload) => {
      if (payload.heldBackIds?.length) {
        heldBackIdsRef.current = payload.heldBackIds;
      }
      if (typeof payload.overflowCount === 'number' && payload.overflowCount > 0) {
        setOverflowSummary(payload.overflowCount);
      }
      enqueue(payload.events || []);
    },
    [enqueue]
  );

  const markSeen = useCallback(
    async (eventId: string, congratulated: boolean) => {
      const base = hallwayOrigin(apiBase);
      const primary = identityKeys[0] || viewerKey;
      await fetch(`${base}/api/celebrations/${encodeURIComponent(eventId)}/seen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          viewerKey: primary,
          viewerKeys: identityKeys,
          congratulated,
        }),
      });
    },
    [apiBase, identityKeys, viewerKey]
  );

  const dismiss = useCallback(() => {
    setQueue((prev) => prev.slice(1));
    setCongratsState('idle');
    setPaused(false);
    setVisibleMs(CELEBRATION_VISIBLE_MS);
    audioPlayedRef.current = false;
    audioPendingRef.current = false;
    try {
      audioRef.current?.pause();
      if (audioRef.current) audioRef.current.currentTime = 0;
    } catch {
      /* ignore */
    }
  }, []);

  const syncVisibleFromAudio = useCallback((audio: HTMLAudioElement) => {
    const durationMs = Number.isFinite(audio.duration) ? audio.duration * 1000 : 0;
    if (durationMs > 0) {
      setVisibleMs(Math.max(CELEBRATION_VISIBLE_MS, Math.ceil(durationMs) + 500));
    }
  }, []);

  const playCelebrationSound = useCallback(() => {
    if (typeof window === 'undefined' || !celebrationSoundOn()) return;
    if (burstSoundPlayedRef.current) return;
    if (audioPlayedRef.current) return;
    try {
      const base = hallwayOrigin(apiBase) || window.location.origin;
      const src = `${base}${CELEBRATION_SOUND_PATH}`;
      if (!audioRef.current) {
        audioRef.current = new Audio(src);
        audioRef.current.preload = 'auto';
        audioRef.current.addEventListener('loadedmetadata', () => {
          if (audioRef.current) syncVisibleFromAudio(audioRef.current);
        });
        audioRef.current.addEventListener('error', () => {
          console.warn(
            `[BookingCelebration] Failed to load celebration sound at ${src}. Expected public file: celebrations/booking-done.mp3`
          );
          audioPendingRef.current = false;
        });
      } else if (audioRef.current.src !== src) {
        audioRef.current.src = src;
      }
      if (audioRef.current.readyState >= 1) {
        syncVisibleFromAudio(audioRef.current);
      }
      audioRef.current.currentTime = 0;
      audioPendingRef.current = true;
      void audioRef.current
        .play()
        .then(() => {
          audioPlayedRef.current = true;
          burstSoundPlayedRef.current = true;
          audioPendingRef.current = false;
          if (audioRef.current) syncVisibleFromAudio(audioRef.current);
        })
        .catch((err) => {
          audioPendingRef.current = true;
          console.warn(
            '[BookingCelebration] Celebration sound blocked or failed; will retry after a user gesture.',
            err
          );
        });
    } catch (err) {
      console.warn('[BookingCelebration] Celebration sound error — popup stays silent.', err);
      audioPendingRef.current = false;
    }
  }, [apiBase, syncVisibleFromAudio]);

  const celebrationEnabled = enabled && shouldRunCelebrationConsumer(surface);

  useEffect(() => {
    setCelebrationSurface(surface === 'hallway' ? 'hallway' : 'crm');
  }, [surface]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    const ch = new BroadcastChannel(CELEBRATION_SHOWN_CHANNEL);
    shownChannelRef.current = ch;
    ch.onmessage = (ev) => {
      const id = (ev.data as { id?: string })?.id;
      if (!id) return;
      claimedIds.current.add(id);
      setQueue((prev) => prev.filter((item) => item.id !== id));
    };
    return () => {
      ch.close();
      shownChannelRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!celebrationEnabled) return;
    if (placement === 'center') pingHallwayCelebrationPrimary();
    const beat = window.setInterval(() => {
      if (placement === 'center') pingHallwayCelebrationPrimary();
    }, 45_000);
    const coordinator = createCelebrationCoordinator(placement === 'center' ? 'hallway' : 'embed');
    const release = coordinator.subscribe((role) => {
      setCoordinatorLeader(role === 'leader');
    });
    return () => {
      window.clearInterval(beat);
      release();
      setCoordinatorLeader(false);
    };
  }, [celebrationEnabled, placement]);

  useEffect(() => {
    if (!celebrationEnabled || identityKeys.length === 0) return;
    const lockKey = 'hw-cele-leader';
    const claim = () => {
      const now = Date.now();
      let currentLock: { id?: string; ts?: number } | null = null;
      try {
        currentLock = JSON.parse(localStorage.getItem(lockKey) || 'null');
      } catch {
        currentLock = null;
      }
      const mine = currentLock?.id === tabId.current;
      const stale = !currentLock?.ts || now - Number(currentLock.ts) > CELEBRATION_LEADER_STALE_MS;
      if (mine || stale) {
        localStorage.setItem(lockKey, JSON.stringify({ id: tabId.current, ts: now }));
        leader.current = true;
        setIsLeaderTab(true);
        return;
      }
      leader.current = false;
      setIsLeaderTab(false);
    };
    claim();
    const beat = window.setInterval(claim, 4000);
    return () => window.clearInterval(beat);
  }, [enabled, identityKeys.length]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setTabVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const canDeliver =
    celebrationEnabled && Boolean(viewerQuery) && isLeaderTab && coordinatorLeader && tabVisible;

  useEffect(() => {
    if (!canDeliver) return;

    const base = hallwayOrigin(apiBase);
    let source: EventSource | null = null;
    let fallbackTimer: number | null = null;
    let fallbackDelay = CELEBRATION_HTTP_FALLBACK_MS;
    let closed = false;

    const mergePull = (events: CelebrationEvent[]) => {
      if (!Array.isArray(events) || events.length === 0) return;
      setQueue((prev) => {
        const showing = prev[0];
        const ids = new Set(
          events.filter((event) => !claimedIds.current.has(event.id)).map((event) => event.id)
        );
        const kept = showing && ids.has(showing.id) ? [showing] : [];
        for (const event of events) {
          if (claimedIds.current.has(event.id)) continue;
          if (kept.some((item) => item.id === event.id)) continue;
          kept.push(event);
        }
        return kept.slice(0, 5);
      });
    };

    const pullOnce = async () => {
      try {
        const res = await fetch(
          `${base}/api/celebrations?viewer=${encodeURIComponent(viewerQuery)}`
        );
        if (!res.ok) return;
        const body = await res.json();
        const payload = parseDeliveryPayload(body);
        mergePull(payload.events);
        if (payload.overflowCount) setOverflowSummary(payload.overflowCount);
        if (payload.heldBackIds?.length) heldBackIdsRef.current = payload.heldBackIds;
      } catch {
        /* ignore */
      }
    };

    const scheduleFallbackPoll = () => {
      if (closed || fallbackTimer != null) return;
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        if (closed) return;
        void pullOnce().finally(() => {
          fallbackDelay = Math.min(
            Math.round(fallbackDelay * 1.5),
            CELEBRATION_HTTP_FALLBACK_MAX_MS
          );
          scheduleFallbackPoll();
        });
      }, fallbackDelay);
    };

    const clearFallbackPoll = () => {
      if (fallbackTimer != null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      fallbackDelay = CELEBRATION_HTTP_FALLBACK_MS;
    };

    const openStream = () => {
      clearFallbackPoll();
      try {
        source?.close();
      } catch {
        /* ignore */
      }
      source = new EventSource(
        `${base}/api/celebrations/stream?viewer=${encodeURIComponent(viewerQuery)}`
      );
      source.onmessage = (message) => {
        try {
          const payload = parseDeliveryPayload(JSON.parse(message.data));
          applyDelivery(payload);
        } catch {
          /* ping or non-JSON */
        }
      };
      source.onerror = () => {
        try {
          source?.close();
        } catch {
          /* ignore */
        }
        source = null;
        scheduleFallbackPoll();
      };
    };

    void pullOnce();
    openStream();

    return () => {
      closed = true;
      clearFallbackPoll();
      try {
        source?.close();
      } catch {
        /* ignore */
      }
      source = null;
    };
  }, [apiBase, canDeliver, applyDelivery, enqueue, viewerQuery]);

  const currentId = current?.id || '';

  useEffect(() => {
    setCardReady(false);
  }, [currentId]);

  useLayoutEffect(() => {
    if (!currentId) return;
    const frame = window.requestAnimationFrame(() => {
      setCardReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [currentId]);

  useEffect(() => {
    if (!currentId) return;
    if (claimedIds.current.has(currentId)) return;
    claimedIds.current.add(currentId);
    setVisibleMs(CELEBRATION_VISIBLE_MS);
    audioPlayedRef.current = false;
    audioPendingRef.current = false;
  }, [currentId]);

  useEffect(() => {
    if (!currentId || !cardReady) return;
    broadcastShown(currentId);
    void markSeen(currentId, false);
    playCelebrationSound();
  }, [broadcastShown, cardReady, currentId, markSeen, playCelebrationSound]);

  // Retry sound after the first user gesture if autoplay was blocked.
  useEffect(() => {
    if (!currentId) return;
    const retry = () => {
      if (!audioPlayedRef.current && audioPendingRef.current) {
        playCelebrationSound();
      }
    };
    window.addEventListener('pointerdown', retry, { passive: true });
    window.addEventListener('keydown', retry);
    return () => {
      window.removeEventListener('pointerdown', retry);
      window.removeEventListener('keydown', retry);
    };
  }, [currentId, playCelebrationSound]);

  useEffect(() => {
    if (!currentId || paused || congratsState === 'sending') return;
    const timer = window.setTimeout(() => {
      void markSeen(currentId, false).finally(dismiss);
    }, visibleMs);
    return () => window.clearTimeout(timer);
  }, [congratsState, currentId, dismiss, markSeen, paused, visibleMs]);

  useEffect(() => {
    if (!current || placement === 'corner') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        void markSeen(current.id, false).finally(dismiss);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, dismiss, markSeen, placement]);

  const ackHeldBack = useCallback(async () => {
    const ids = heldBackIdsRef.current;
    if (!ids.length) return;
    const base = hallwayOrigin(apiBase);
    try {
      await fetch(`${base}/api/celebrations/ack-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          viewerKey: identityKeys[0] || viewerKey,
          viewerKeys: identityKeys,
          eventIds: ids,
        }),
      });
    } catch {
      /* ignore */
    }
    heldBackIdsRef.current = [];
  }, [apiBase, identityKeys, viewerKey]);

  useEffect(() => {
    if (current || queue.length > 0 || overflowSummary == null || overflowSummary <= 0) return;
    void ackHeldBack();
  }, [ackHeldBack, current, overflowSummary, queue.length]);

  useEffect(() => {
    if (current || queue.length > 0 || overflowSummary == null || overflowSummary <= 0) return;
    const closeSummary = () => {
      void ackHeldBack().finally(() => setOverflowSummary(null));
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeSummary();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ackHeldBack, current, overflowSummary, queue.length]);

  if (!current && overflowSummary != null && overflowSummary > 0) {
    const closeSummary = () => {
      void ackHeldBack().finally(() => setOverflowSummary(null));
    };
    return (
      <div className="hw-cele-center" role="status" aria-live="polite">
        <style>{`
          .hw-cele-center { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; background: rgba(15, 23, 42, 0.28); font-family: Manrope, "Segoe UI", sans-serif; }
          .hw-cele-summary { background: #fff; color: #111827; border-radius: 16px; padding: 20px 24px; box-shadow: 0 18px 50px rgba(15, 23, 42, 0.22); max-width: min(420px, calc(100vw - 32px)); text-align: center; }
          .hw-cele-summary h2 { margin: 0; font-size: 18px; font-weight: 800; }
          .hw-cele-summary p { margin: 8px 0 0; color: #475467; font-size: 13px; }
          .hw-cele-summary button { margin-top: 14px; height: 34px; border-radius: 10px; border: 1px solid #e5e7eb; background: #fff; font-weight: 700; padding: 0 14px; cursor: pointer; }
        `}</style>
        <div className="hw-cele-summary">
          <h2>+{overflowSummary} more bookings today</h2>
          <p>Your team closed additional deals. See the Deals &amp; Bookings feed for the full list.</p>
          <button type="button" onClick={closeSummary}>
            Done
          </button>
        </div>
      </div>
    );
  }

  if (!current) return null;

  const close = () => {
    void markSeen(current.id, false).finally(dismiss);
  };

  const congratulate = async () => {
    if (congratsState !== 'idle') return;
    setCongratsState('sending');
    const base = hallwayOrigin(apiBase);
    try {
      const res = await fetch(
        `${base}/api/celebrations/${encodeURIComponent(current.id)}/congratulate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            viewerKey: identityKeys[0] || viewerKey,
            viewerKeys: identityKeys,
            authorName: viewerName || 'Hub member',
          }),
        }
      );
      if (!res.ok) throw new Error('comment failed');
      setCongratsState('sent');
    } catch {
      setCongratsState('idle');
    }
  };

  const view = async () => {
    await markSeen(current.id, false).catch(() => undefined);
    const base = hallwayOrigin(apiBase) || window.location.origin;
    window.location.assign(`${base}/?announcement=${encodeURIComponent(current.announcementId)}`);
  };

  const corner = placement === 'corner';
  const reduceMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const gif = `${hallwayOrigin(apiBase) || ''}/celebrations/booking.gif`;

  return (
    <div className={corner ? 'hw-cele-corner' : 'hw-cele-center'} role="status" aria-live="polite">
      <style>{`
        .hw-cele-center, .hw-cele-corner, .hw-cele-card, .hw-cele-card * { box-sizing: border-box; font-family: Manrope, "Segoe UI", sans-serif; }
        .hw-cele-center { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; background: rgba(15, 23, 42, 0.28); }
        .hw-cele-corner { position: fixed; right: 16px; bottom: 16px; z-index: 80; }
        .hw-cele-card { width: min(420px, calc(100vw - 32px)); background: #fff; color: #111827; border-radius: 16px; box-shadow: 0 18px 50px rgba(15, 23, 42, 0.22); overflow: hidden; }
        .hw-cele-gif { display: block; width: 100%; height: 132px; object-fit: cover; background: #fff7f6; }
        .hw-cele-body { padding: 14px 16px 16px; }
        .hw-cele-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
        .hw-cele-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 999px; background: #fff1f0; color: #c81e1e; font-size: 11px; font-weight: 800; letter-spacing: 0.02em; }
        .hw-cele-x { border: 0; background: transparent; color: #667085; cursor: pointer; font-size: 18px; line-height: 1; padding: 0 2px; }
        .hw-cele-name { margin: 8px 0 0; font-size: 18px; font-weight: 800; line-height: 1.25; }
        .hw-cele-meta { margin: 4px 0 0; color: #475467; font-size: 13px; line-height: 1.4; }
        .hw-cele-amt { color: #111827; font-weight: 800; }
        .hw-cele-actions { display: flex; gap: 8px; margin-top: 12px; }
        .hw-cele-btn { height: 34px; border-radius: 10px; border: 1px solid #e5e7eb; background: #fff; color: #111827; font-weight: 700; font-size: 13px; padding: 0 12px; cursor: pointer; }
        .hw-cele-btn.primary { background: #e8201c; border-color: #e8201c; color: #fff; }
        .hw-cele-btn:disabled { opacity: 0.7; cursor: default; }
      `}</style>
      <div
        className="hw-cele-card"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        {reduceMotion ? null : <img className="hw-cele-gif" alt="" src={gif} />}
        <div className="hw-cele-body">
          <div className="hw-cele-top">
            <span className="hw-cele-tag">{current.typeLabel}</span>
            <button type="button" className="hw-cele-x" aria-label="Close" onClick={close}>
              ×
            </button>
          </div>
          <p className="hw-cele-name">
            {current.salespersonName}
            {current.branchName ? ` · ${current.branchName}` : ''}
          </p>
          <p className="hw-cele-meta">
            {current.customerName?.trim() || 'Customer'} ·{' '}
            <span className="hw-cele-amt">{current.quoteFormatted || '—'}</span>
          </p>
          <div className="hw-cele-actions">
            <button
              type="button"
              className="hw-cele-btn primary"
              disabled={congratsState !== 'idle'}
              onClick={() => void congratulate()}
            >
              {congratsState === 'sent'
                ? 'Sent'
                : congratsState === 'sending'
                  ? 'Sending'
                  : 'Congratulate'}
            </button>
            <button type="button" className="hw-cele-btn" onClick={() => void view()}>
              View
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
