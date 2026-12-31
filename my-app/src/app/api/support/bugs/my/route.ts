import { NextResponse } from 'next/server';
import {
  assertEmployeeReporter,
  parseSupportBugActor,
  reporterIdFromActor,
} from '@/lib/bugApiAuth';
import { listSupportBugReports } from '@/lib/supportBugReportsDb';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const rawActor = url.searchParams.get('actor');
    if (!rawActor) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Actor context is required.' },
        { status: 401 }
      );
    }
    let actor;
    try {
      actor = parseSupportBugActor(JSON.parse(rawActor));
    } catch {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Invalid actor payload.' },
        { status: 401 }
      );
    }
    if (!actor) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Actor context is required.' },
        { status: 401 }
      );
    }
    try {
      assertEmployeeReporter(actor);
    } catch {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Access denied.' },
        { status: 403 }
      );
    }
    const reporterId = reporterIdFromActor(actor);
    const items = await listSupportBugReports({ reporterId, includeReporterName: false });
    return NextResponse.json({ success: true, items, total: items.length });
  } catch (err: unknown) {
    console.error('GET /api/support/bugs/my failed:', err);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to list your bug reports.' },
      { status: 500 }
    );
  }
}