import { NextResponse } from 'next/server';
import { BUG_EVIDENCE_MULTIPART_CHUNK_BYTES } from '@/lib/bugEvidenceLimits';
import { uploadMultipartBugEvidencePart } from '@/lib/supportBugEvidence';
import { authorizeBugEvidenceUpload } from '@/lib/supportBugEvidenceUploadAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const rawActor = form.get('actor');
    const actor = authorizeBugEvidenceUpload(
      typeof rawActor === 'string' ? JSON.parse(rawActor) : rawActor
    );
    if (actor instanceof NextResponse) return actor;

    const sessionId = String(form.get('sessionId') || '').trim();
    const partNumber = Number(form.get('partNumber'));
    const chunk = form.get('chunk');
    if (!sessionId) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'sessionId is required.' },
        { status: 400 }
      );
    }
    if (!(chunk instanceof File)) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'chunk file is required.' },
        { status: 400 }
      );
    }
    if (chunk.size > BUG_EVIDENCE_MULTIPART_CHUNK_BYTES + 256 * 1024) {
      return NextResponse.json(
        { success: false, code: 'PART_TOO_LARGE', message: 'Chunk exceeds allowed part size.' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await chunk.arrayBuffer());
    await uploadMultipartBugEvidencePart(sessionId, partNumber, buffer);
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    console.error('POST /api/support/bugs/evidence/multipart/part failed:', err);
    const message = err instanceof Error ? err.message : 'PART_FAILED';
    const status =
      message === 'SESSION_NOT_FOUND'
        ? 404
        : message === 'INVALID_PART' ||
            message === 'PART_TOO_LARGE' ||
            message === 'INVALID_LAST_PART_SIZE'
          ? 400
          : 500;
    return NextResponse.json(
      { success: false, code: message, message: 'Failed to upload part.' },
      { status }
    );
  }
}
