import { NextResponse } from 'next/server';
import {
  isCampaignVisibleOnRail,
  matchesCampaignAudience,
} from '@/lib/campaignSchedule';
import { assertCampaignAdmin, parseCampaignActor } from '@/lib/campaignApiAuth';
import { createCampaign, listAllCampaigns } from '@/lib/db';
import { isAdmin } from '@/lib/permissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function serializeCampaign(c: Awaited<ReturnType<typeof listAllCampaigns>>[number]) {
  return {
    id: c.id,
    title: c.title,
    subtitle: c.subtitle,
    imageUrl: c.imageUrl,
    buttonLink: c.buttonLink,
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    audience: c.audience,
    sortOrder: c.sortOrder,
    isActive: c.isActive,
  };
}

/** List campaigns for home rail or admin manage drawer. */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const manage = url.searchParams.get('manage') === '1';
    const viewerAudience = url.searchParams.get('audience') || '';
    const actorParam = url.searchParams.get('actor');
    let actor = null;
    if (actorParam) {
      try {
        actor = parseCampaignActor(JSON.parse(actorParam));
      } catch {
        actor = null;
      }
    }

    const all = await listAllCampaigns();

    if (manage) {
      if (!isAdmin(actor)) {
        return NextResponse.json(
          { error: 'Forbidden: only administrators can manage campaigns.' },
          { status: 403 }
        );
      }
      return NextResponse.json({ campaigns: all.map(serializeCampaign) });
    }

    const campaigns = all
      .filter((c) => isCampaignVisibleOnRail(c))
      .filter((c) => matchesCampaignAudience(c.audience, viewerAudience))
      .map(serializeCampaign);

    return NextResponse.json({ campaigns });
  } catch (err: unknown) {
    console.error('Error fetching campaigns:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json(
      { error: 'Failed to fetch campaigns', details: message },
      { status: 500 }
    );
  }
}

/** Create a new campaign (admin). */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    assertCampaignAdmin(body?.actor || body?.author);

    if (!body?.title || !String(body.title).trim()) {
      return NextResponse.json({ error: 'Campaign title is required' }, { status: 400 });
    }
    if (!body?.imageUrl || !String(body.imageUrl).trim()) {
      return NextResponse.json({ error: 'Campaign image is required' }, { status: 400 });
    }

    const campaign = await createCampaign({
      title: body.title,
      subtitle: body.subtitle,
      imageUrl: body.imageUrl,
      buttonLink: body.buttonLink,
      startsAt: body.startsAt,
      endsAt: body.endsAt,
      audience: body.audience,
      isActive: body.isActive !== false,
      sortOrder: body.sortOrder,
    });

    return NextResponse.json({ success: true, campaign: serializeCampaign(campaign) });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'FORBIDDEN') {
      return NextResponse.json(
        { error: 'Forbidden: only administrators can edit campaigns.' },
        { status: 403 }
      );
    }
    console.error('Error creating campaign:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    const status = message.includes('required') || message.includes('Invalid') ? 400 : 500;
    return NextResponse.json(
      { error: 'Failed to create campaign', details: message },
      { status }
    );
  }
}