import { NextResponse } from 'next/server';
import { readPendingEvidenceFile } from '@/lib/supportBugEvidence';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const file = await readPendingEvidenceFile(id);
  if (!file) {
    return NextResponse.json({ success: false, message: 'Not found.' }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      'Content-Type': file.contentType,
      'Cache-Control': 'private, max-age=3600',
    },
  });
}