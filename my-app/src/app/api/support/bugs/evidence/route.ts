import { NextResponse } from 'next/server';
import { assertBugAdmin, assertEmployeeReporter, parseSupportBugActor } from '@/lib/bugApiAuth';
import { canAccessBugAdmin } from '@/lib/bugAccess';
import { uploadBugEvidenceFile } from '@/lib/supportBugEvidence';
import type { BugEvidenceUploadMetadataDto } from '@/types/supportBugApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const rawActor = form.get('actor');
    const actor = parseSupportBugActor(
      typeof rawActor === 'string' ? JSON.parse(rawActor) : rawActor
    );
    if (!actor) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Actor context is required.' },
        { status: 401 }
      );
    }
    const isAdmin = canAccessBugAdmin(actor);
    if (!isAdmin) {
      try {
        assertEmployeeReporter(actor);
      } catch {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', message: 'Only employees or Super Admin may upload evidence.' },
          { status: 403 }
        );
      }
    } else {
      assertBugAdmin(actor);
    }

    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Evidence file is required.' },
        { status: 400 }
      );
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const metaRaw = form.get('metadata');
    let meta: BugEvidenceUploadMetadataDto = { source: 'upload', annotations: [] };
    if (typeof metaRaw === 'string' && metaRaw.trim()) {
      meta = JSON.parse(metaRaw) as BugEvidenceUploadMetadataDto;
    }

    let contentType = file.type || '';
    if (!contentType) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.mp4')) contentType = 'video/mp4';
      else if (lower.endsWith('.webm')) contentType = 'video/webm';
      else if (lower.endsWith('.mov')) contentType = 'video/quicktime';
      else contentType = 'image/png';
    }
    const result = await uploadBugEvidenceFile(buffer, contentType, file.name, meta);
    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (err: unknown) {
    console.error('POST /api/support/bugs/evidence failed:', err);
    const message = err instanceof Error ? err.message : 'UPLOAD_FAILED';
    const status = message === 'FILE_TOO_LARGE' || message === 'INVALID_TYPE' ? 400 : 500;
    return NextResponse.json(
      {
        success: false,
        code: message,
        message:
          message === 'FILE_TOO_LARGE'
            ? 'File exceeds the maximum upload size (images 8 MB, videos 50 MB).'
            : message === 'INVALID_TYPE'
              ? 'Allowed types: JPEG, PNG, WebP, MP4, WebM, or MOV video.'
              : 'Failed to upload evidence.',
      },
      { status }
    );
  }
}