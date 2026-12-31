import { NextResponse } from 'next/server';
import { bugEvidenceMaxBytesForMime, isBugEvidenceAllowedMime } from '@/lib/bugEvidenceLimits';
import { beginMultipartBugEvidenceUpload } from '@/lib/supportBugEvidence';
import { authorizeBugEvidenceUpload } from '@/lib/supportBugEvidenceUploadAuth';
import type { BugEvidenceUploadMetadataDto } from '@/types/supportBugApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      actor?: unknown;
      contentType?: string;
      fileName?: string;
      fileSize?: number;
      metadata?: BugEvidenceUploadMetadataDto;
    };
    const actor = authorizeBugEvidenceUpload(body.actor);
    if (actor instanceof NextResponse) return actor;

    const contentType = String(body.contentType || '').trim();
    const fileSize = Number(body.fileSize);
    const fileName = String(body.fileName || '').trim();
    if (!isBugEvidenceAllowedMime(contentType)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_TYPE', message: 'Invalid file type.' },
        { status: 400 }
      );
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'fileSize is required.' },
        { status: 400 }
      );
    }
    if (fileSize > bugEvidenceMaxBytesForMime(contentType)) {
      return NextResponse.json(
        {
          success: false,
          code: 'FILE_TOO_LARGE',
          message: contentType.startsWith('video/')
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

    const result = await beginMultipartBugEvidenceUpload(contentType, fileName, fileSize, meta);
    return NextResponse.json({ success: true, ...result });
  } catch (err: unknown) {
    console.error('POST /api/support/bugs/evidence/multipart/init failed:', err);
    const message = err instanceof Error ? err.message : 'INIT_FAILED';
    if (message === 'S3_NOT_CONFIGURED') {
      return NextResponse.json(
        { success: false, code: 'S3_NOT_CONFIGURED', message: 'S3 is not configured on the server.' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { success: false, code: message, message: 'Failed to start chunked upload.' },
      { status: 500 }
    );
  }
}