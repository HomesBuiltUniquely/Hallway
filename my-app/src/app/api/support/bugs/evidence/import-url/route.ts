import { NextResponse } from 'next/server';
import { assertBugAdmin, assertEmployeeReporter, parseSupportBugActor } from '@/lib/bugApiAuth';
import { canAccessBugAdmin } from '@/lib/bugAccess';
import { BUG_EVIDENCE_MAX_BYTES } from '@/lib/supportBugEvidence';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { url?: string; actor?: unknown };
    const actor = parseSupportBugActor(body.actor);
    if (!actor) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (canAccessBugAdmin(actor)) {
      assertBugAdmin(actor);
    } else {
      assertEmployeeReporter(actor);
    }

    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!isHttpUrl(url)) {
      return NextResponse.json({ message: 'Invalid URL' }, { status: 400 });
    }

    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
      headers: { Accept: 'image/*,*/*;q=0.8' },
    });
    if (!res.ok) {
      return NextResponse.json({ message: 'Fetch failed' }, { status: 502 });
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0 || buffer.length > BUG_EVIDENCE_MAX_BYTES) {
      return NextResponse.json({ message: 'Invalid image size' }, { status: 400 });
    }

    const contentType =
      res.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png';
    const type =
      contentType.startsWith('image/') &&
      ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(contentType)
        ? contentType
        : 'image/png';

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': type,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ message: 'Import failed' }, { status: 500 });
  }
}