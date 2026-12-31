import { NextResponse } from 'next/server';
import { canAccessBugAdmin } from '@/lib/bugAccess';
import {
  assertEmployeeReporter,
  parseSupportBugActor,
} from '@/lib/bugApiAuth';
import {
  createSupportBugReport,
  listSupportBugReports,
  validateReportBugRequest,
} from '@/lib/supportBugReportsDb';
import type { ReportBugApiBody, ReportBugRequestDto } from '@/types/supportBugApi';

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

    if (!canAccessBugAdmin(actor)) {
      return NextResponse.json(
        {
          success: false,
          code: 'FORBIDDEN',
          message: 'Super Admin access required. Employees should use GET /api/support/bugs/my.',
        },
        { status: 403 }
      );
    }
    const items = await listSupportBugReports({ includeReporterName: true });
    return NextResponse.json({ success: true, items, total: items.length });
  } catch (err: unknown) {
    console.error('GET /api/support/bugs failed:', err);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to list bug reports.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const raw = (await request.json()) as Partial<ReportBugApiBody>;
    const actor = parseSupportBugActor(raw.actor);
    if (!actor) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Reporter context (actor) is required.' },
        { status: 401 }
      );
    }

    try {
      assertEmployeeReporter(actor);
    } catch (e) {
      const code = e instanceof Error && e.message === 'FORBIDDEN_ADMIN' ? 'FORBIDDEN' : 'FORBIDDEN';
      return NextResponse.json(
        {
          success: false,
          code,
          message: 'Only employees may create bug reports through this endpoint.',
        },
        { status: 403 }
      );
    }

    const body: ReportBugRequestDto = {
      issueTitle: String(raw.issueTitle || ''),
      issueType: raw.issueType as ReportBugRequestDto['issueType'],
      suggestedSeverity: raw.suggestedSeverity as ReportBugRequestDto['suggestedSeverity'],
      module: raw.module as ReportBugRequestDto['module'],
      description: String(raw.description || ''),
      expectedBehaviour: String(raw.expectedBehaviour || ''),
      stepsToReproduce: String(raw.stepsToReproduce || ''),
      attachmentIds: Array.isArray(raw.attachmentIds)
        ? raw.attachmentIds.map(String)
        : undefined,
    };

    const fieldErrors = validateReportBugRequest(body);
    if (Object.keys(fieldErrors).length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'VALIDATION_ERROR',
          message: 'Invalid bug report payload.',
          fieldErrors,
        },
        { status: 400 }
      );
    }

    const bug = await createSupportBugReport(actor, body);
    const response = {
      success: true,
      message: 'Bug report created successfully.',
      bug,
    };
    return NextResponse.json(response, { status: 201 });
  } catch (err: unknown) {
    console.error('POST /api/support/bugs failed:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    const persistenceFailed = message.includes('INSERT_FAILED');
    return NextResponse.json(
      {
        success: false,
        code: persistenceFailed ? 'PERSISTENCE_ERROR' : 'SERVER_ERROR',
        message: persistenceFailed
          ? 'Bug report could not be saved to the database. Check server DB_HOST matches your local MySQL if developing locally.'
          : 'Failed to create bug report.',
        details: process.env.NODE_ENV === 'development' ? message : undefined,
      },
      { status: 500 }
    );
  }
}