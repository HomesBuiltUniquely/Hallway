import { NextResponse } from 'next/server';
import { assertBugAdmin, assertEmployeeReporter, parseSupportBugActor } from '@/lib/bugApiAuth';
import { canAccessBugAdmin } from '@/lib/bugAccess';
import { bugEvidenceMaxBytesForMime, isBugEvidenceAllowedMime } from '@/lib/bugEvidenceLimits';
import { createPresignedBugEvidenceUpload } from '@/lib/supportBugEvidence';
import type { BugEvidenceUploadMetadataDto } from '@/types/supportBugApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(
    {
      success: false,
      code: 'METHOD_NOT_ALLOWED',
      message: 'Use POST to request a presigned evidence upload URL.',
    },
    { status: 405 }
  );
}

type PresignBody = {
  actor?: unknown;
  contentType?: string;
  fileName?: string;
  fileSize?: number;
  metadata?: BugEvidenceUploadMetadataDto;
};

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as PresignBody;
    const actor = parseSupportBugActor(body.actor);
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

    const contentType = String(body.contentType || '').trim();
    const fileSize = Number(body.fileSize);
    const fileName = String(body.fileName || '').trim();
    if (!isBugEvidenceAllowedMime(contentType)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_TYPE', message: 'Allowed types: JPEG, PNG, WebP, MP4, WebM, or MOV video.' },
        { status: 400 }
      );
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'fileSize is required.' },
        { status: 400 }
      );
    }
    const maxBytes = bugEvidenceMaxBytesForMime(contentType);
    if (fileSize > maxBytes) {
      return NextResponse.json(
        {
          success: false,
          code: 'FILE_TOO_LARGE',
          message:
            contentType.startsWith('video/')
              ? 'Video exceeds the maximum upload size (50 MB).'
              : 'Image exceeds the maximum upload size (8 MB).',
        },
        { status: 400 }
      );
    }

    const meta: BugEvidenceUploadMetadataDto = {
      source: body.metadata?.source || 'upload',
      caption: body.metadata?.caption,
      annotations: body.metadata?.annotations || [],
      annotationSpace: body.metadata?.annotationSpace,
    };

    const result = await createPresignedBugEvidenceUpload(contentType, fileName, fileSize, meta);
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (err: unknown) {
    console.error('POST /api/support/bugs/evidence/presign failed:', err);
    const message = err instanceof Error ? err.message : 'PRESIGN_FAILED';
    if (message === 'S3_NOT_CONFIGURED') {
      return NextResponse.json(
        {
          success: false,
          code: 'S3_NOT_CONFIGURED',
          message: 'Direct upload is not available; use standard upload on local dev.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { success: false, code: message, message: 'Failed to prepare evidence upload.' },
      { status: 500 }
    );
  }
}