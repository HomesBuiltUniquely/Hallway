import { NextResponse } from 'next/server';
import {
  assertBugAdmin,
  assertEmployeeReporter,
  parseSupportBugActor,
  reporterIdFromActor,
} from '@/lib/bugApiAuth';
import {
  getSupportBugReportById,
  patchSupportBugReport,
  rowToAdminDetailDto,
  rowToDetailDto,
} from '@/lib/supportBugReportsDb';
import { canAccessBugAdmin } from '@/lib/bugAccess';
import type { SupportBugActorDto } from '@/types/supportBugApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

function parseActorFromRequest(request: Request): SupportBugActorDto | null {
  const url = new URL(request.url);
  const raw = url.searchParams.get('actor');
  if (!raw) return null;
  try {
    return parseSupportBugActor(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const actor = parseActorFromRequest(request);
    if (!actor) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Actor context is required.' },
        { status: 401 }
      );
    }

    const row = await getSupportBugReportById(id);
    if (!row) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Bug report not found.' },
        { status: 404 }
      );
    }

    const isAdmin = canAccessBugAdmin(actor);
    if (!isAdmin) {
      try {
        assertEmployeeReporter(actor);
      } catch {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', message: 'Access denied.' },
          { status: 403 }
        );
      }
      if (row.reporter_id !== reporterIdFromActor(actor)) {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', message: 'This ticket does not belong to you.' },
          { status: 403 }
        );
      }
      return NextResponse.json({ success: true, bug: rowToDetailDto(row) });
    }

    return NextResponse.json({ success: true, bug: rowToAdminDetailDto(row) });
  } catch (err: unknown) {
    console.error(`GET /api/support/bugs/[id] failed:`, err);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to load bug report.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const actor = parseSupportBugActor(body.actor);
    if (!actor) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Actor context is required.' },
        { status: 401 }
      );
    }

    const existing = await getSupportBugReportById(id);
    if (!existing) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Bug report not found.' },
        { status: 404 }
      );
    }

    if (!canAccessBugAdmin(actor)) {
      return NextResponse.json(
        {
          success: false,
          code: 'FORBIDDEN',
          message: 'Super Admin updates only. Use POST /comments or /reopen as an employee.',
        },
        { status: 403 }
      );
    }
    assertBugAdmin(actor);

    const updated = await patchSupportBugReport(id, {
      status: body.status as never,
      severity: body.severity as string | undefined,
      fixReference: body.fixReference as string | undefined,
      resolutionSummary: body.resolutionSummary as string | undefined,
      duplicateOfId: body.duplicateOfId as string | null | undefined,
      superAdminPublicUpdate: body.superAdminPublicUpdate as string | undefined,
      resolvedAt: body.resolvedAt as string | null | undefined,
      publicComments: body.publicComments as never,
      internalNotes: body.internalNotes as never,
      activity: body.activity as never,
      evidence: body.evidence as never,
    });

    const bug = rowToAdminDetailDto(updated);
    return NextResponse.json({ success: true, bug });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
  const code =
      msg === 'FORBIDDEN' ? 403 : msg === 'RESOLUTION_REQUIRED' ? 400 : 500;
    console.error(`PATCH /api/support/bugs/[id] failed:`, err);
    return NextResponse.json(
      {
        success: false,
        code: err instanceof Error ? err.message : 'SERVER_ERROR',
        message:
          msg === 'RESOLUTION_REQUIRED'
            ? 'Resolution summary is required before marking solved.'
            : 'Failed to update bug report.',
      },
      { status: code }
    );
  }
}