'use client';

import React, { useEffect, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { formatCampaignScheduleLine } from '@/lib/campaignSchedule';
import { shouldShowCampaignOverlayText } from '@/lib/hallwayHomeLayout';

export type CampaignRailCardProps = {
  title: string;
  subtitle: string;
  imageUrl: string;
  buttonLink: string;
  endsAt: string;
  audience: string;
  onOpenView?: () => void;
};

export default function CampaignRailCard({
  title,
  subtitle,
  imageUrl,
  endsAt,
  audience,
  onOpenView,
}: CampaignRailCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);
  const displayTitle = title.trim() || 'Campaign title';
  const showOverlay = shouldShowCampaignOverlayText({ imageUrl, imgFailed });
  const hasHeroImage = Boolean(imageUrl && !imgFailed);
  const zoomable = Boolean(onOpenView);

  const hero = (
    <div
      className={`group/hero relative flex aspect-[16/8] shrink-0 items-end overflow-hidden p-3 ${
        hasHeroImage
          ? 'bg-slate-100 dark:bg-slate-900'
          : 'bg-gradient-to-br from-[#EF0101] to-[#7a0000]'
      } ${zoomable ? 'cursor-zoom-in' : ''}`}
    >
      {hasHeroImage ? (
        <img
          src={imageUrl}
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          draggable={false}
          onError={() => setImgFailed(true)}
        />
      ) : null}
      <span className="absolute left-2.5 top-2.5 z-[1] rounded-full bg-white/95 px-2 py-0.5 text-[10.5px] font-bold text-teal-700">
        ● Live
      </span>
      {zoomable && (
        <span className="absolute bottom-2.5 right-2.5 z-[1] flex h-6 w-6 items-center justify-center rounded-full bg-white/95 text-slate-800 opacity-0 transition-opacity group-hover/hero:opacity-100">
          <Maximize2 className="h-3.5 w-3.5" />
        </span>
      )}
      {showOverlay && (
        <div className="relative z-[1] max-w-[82%] text-white">
          <p className="text-lg font-extrabold leading-tight drop-shadow-[0_2px_12px_rgba(0,0,0,0.35)]">
            {displayTitle}
          </p>
          {subtitle.trim() ? (
            <p className="mt-1 text-[11px] font-semibold opacity-90">{subtitle}</p>
          ) : null}
        </div>
      )}
    </div>
  );

  const footer = (
    <div className="border-t border-slate-100 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-panel">
      <p className="line-clamp-2 font-bold text-slate-900 dark:text-white">{displayTitle}</p>
      {subtitle.trim() && hasHeroImage ? (
        <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">{subtitle}</p>
      ) : null}
      <p className="mt-0.5 text-[11px] text-slate-500">
        {formatCampaignScheduleLine(endsAt, audience)}
      </p>
    </div>
  );

  const inner = (
    <>
      {hero}
      {footer}
    </>
  );

  if (zoomable) {
    return (
      <button
        type="button"
        title="Click to view"
        className="h-full w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-opacity hover:opacity-95 dark:border-slate-700 dark:bg-panel"
        onClick={onOpenView}
      >
        {inner}
      </button>
    );
  }

  return (
    <div className="flex-none overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-panel">
      {inner}
    </div>
  );
}
