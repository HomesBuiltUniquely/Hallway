import { NextResponse } from 'next/server';
import { assertCampaignAdmin } from '@/lib/campaignApiAuth';
import { deleteCampaign, getCampaignById, updateCampaign } from '@/lib/db';
import { deleteCampaignImage } from '@/lib/s3CampaignImages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function serializeCampaign(c: NonNullable<Awaited<ReturnType<typeof getCampaignById>>>) {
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

type RouteCtx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteCtx) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    assertCampaignAdmin(body?.actor || body?.author);

    const previous = await getCampaignById(id);
    if (!previous) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const campaign = await updateCampaign(id, {
      title: body.title,
      subtitle: body.subtitle,
      imageUrl: body.imageUrl,
      buttonLink: body.buttonLink,
      startsAt: body.startsAt,
      endsAt: body.endsAt,
      audience: body.audience,
      isActive: body.isActive,
      sortOrder: body.sortOrder,
    });

    if (
      body.imageUrl &&
      previous.imageUrl &&
      previous.imageUrl !== body.imageUrl
    ) {
      await deleteCampaignImage(previous.imageUrl);
    }

    return NextResponse.json({ success: true, campaign: campaign ? serializeCampaign(campaign) : null });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'FORBIDDEN') {
      return NextResponse.json(
        { error: 'Forbidden: only administrators can edit campaigns.' },
        { status: 403 }
      );
    }
    console.error('Error updating campaign:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    const status =
      message.includes('not found') || message.includes('Invalid') ? 400 : 500;
    return NextResponse.json(
      { error: 'Failed to update campaign', details: message },
      { status }
    );
  }
}

export async function DELETE(request: Request, context: RouteCtx) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    assertCampaignAdmin(body?.actor || body?.author);

    const existing = await getCampaignById(id);
    if (!existing) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const ok = await deleteCampaign(id);
    if (existing.imageUrl) {
      await deleteCampaignImage(existing.imageUrl);
    }

    return NextResponse.json({ success: ok });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'FORBIDDEN') {
      return NextResponse.json(
        { error: 'Forbidden: only administrators can edit campaigns.' },
        { status: 403 }
      );
    }
    console.error('Error deleting campaign:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json(
      { error: 'Failed to delete campaign', details: message },
      { status: 500 }
    );
  }
}