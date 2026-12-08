import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { assertCampaignAdmin, parseCampaignActor } from '@/lib/campaignApiAuth';
import {
  isS3CampaignConfigured,
  uploadCampaignImage,
} from '@/lib/s3CampaignImages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const actorRaw = form.get('actor');
    let actor = null;
    if (typeof actorRaw === 'string') {
      try {
        actor = parseCampaignActor(JSON.parse(actorRaw));
      } catch {
        actor = null;
      }
    }
    assertCampaignAdmin(actor);

    if (!isS3CampaignConfigured()) {
      return NextResponse.json(
        { error: 'Image upload is not configured (missing AWS/S3 environment).' },
        { status: 503 }
      );
    }

    const file = form.get('file');
    if (!file || !(file instanceof Blob)) {
      return NextResponse.json({ error: 'Image file is required' }, { status: 400 });
    }

    const campaignId =
      String(form.get('campaignId') || '').trim() || `draft-${randomUUID()}`;
    const buffer = Buffer.from(await file.arrayBuffer());
    const contentType =
      typeof file.type === 'string' ? file.type : 'application/octet-stream';

    const { imageUrl, s3Key } = await uploadCampaignImage(buffer, campaignId, contentType);
    return NextResponse.json({ success: true, imageUrl, s3Key, campaignId });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'FORBIDDEN') {
      return NextResponse.json(
        { error: 'Forbidden: only administrators can upload campaign images.' },
        { status: 403 }
      );
    }
    console.error('Error uploading campaign image:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    const status =
      message.includes('5 MB') ||
      message.includes('allowed') ||
      message.includes('Invalid')
        ? 400
        : 500;
    return NextResponse.json(
      { error: 'Failed to upload image', details: message },
      { status }
    );
  }
}