/**
 * Home feed scroll viewport — sized near Today+Actions+Campaigns stack
 * so bottoms stay close without mt-auto gaps between right widgets.
 */
export const HOME_MAIN_RAIL_MAX_H = '40rem';

/** Tailwind class for the home announcement scroll viewport. */
export const homeMainRailScrollClass = 'max-h-[40rem]';

/** Shared vertical scroll styling (announcements + campaigns). */
export const homeRailScrollClass = 'home-rail-scroll pr-1';

/** HTML prototype campaign list cap (px); used as max when flex parent is larger. */
export const CAMPAIGN_INNER_SCROLL_MAX_PX = 330;

/**
 * Reference HTML: overlay title on hero only when no image or forced overlay mode.
 */
export function shouldShowCampaignOverlayText(input: {
  imageUrl?: string | null;
  imgFailed?: boolean;
  forceOverlay?: boolean;
}): boolean {
  const hasImage = Boolean(String(input.imageUrl || '').trim()) && !input.imgFailed;
  if (input.forceOverlay) return true;
  return !hasImage;
}