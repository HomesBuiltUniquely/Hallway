import { NextResponse } from 'next/server';
import { completeMultipartBugEvidenceUpload } from '@/lib/supportBugEvidence';
import { authorizeBugEvidenceUpload } from '@/lib/supportBugEvidenceUploadAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { actor?: unknown; sessionId?: string };
    const actor = authorizeBugEvidenceUpload(body.actor);
    if (actor instanceof NextResponse) return actor;

    const sessionId = String(body.sessionId || '').trim();
    if (!sessionId) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'sessionId is required.' },
        { status: 400 }
      );
    }

    const result = await completeMultipartBugEvidenceUpload(sessionId);
    return NextResponse.json({ success: true, ...result });
  } catch (err: unknown) {
    console.error('POST /api/support/bugs/evidence/multipart/complete failed:', err);
    const message = err instanceof Error ? err.message : 'COMPLETE_FAILED';
    const status =
      message === 'SESSION_NOT_FOUND' ? 404 : message === 'INCOMPLETE_UPLOAD' ? 400 : 500;
    const friendly =
      message.includes('smaller than the minimum allowed size')
        ? 'Upload failed: internal chunk size did not meet S3 rules. Please retry after redeploy.'
        : message === 'INCOMPLETE_UPLOAD'
          ? 'Not all file chunks were received before finalize.'
          : 'Failed to complete upload.';
    return NextResponse.json(
      { success: false, code: message, message: friendly },
      { status }
    );
  }
}
