import { NextResponse } from 'next/server';
import {
  assertEmployeeReporter,
  parseSupportBugActor,
  reporterIdFromActor,
} from '@/lib/bugApiAuth';
import {
  getSupportBugReportById,
  reopenSupportBugReport,
  rowToDetailDto,
} from '@/lib/supportBugReportsDb';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      actor?: unknown;
      comment?: string;
      attachmentIds?: string[];
    };
    const actor = parseSupportBugActor(body.actor);
    if (!actor) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Actor context is required.' },
        { status: 401 }
      );
    }
    assertEmployeeReporter(actor);

    const existing = await getSupportBugReportById(id);
    if (!existing) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Bug report not found.' },
        { status: 404 }
      );
    }
    if (existing.reporter_id !== reporterIdFromActor(actor)) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'This ticket does not belong to you.' },
        { status: 403 }
      );
    }

    const updated = await reopenSupportBugReport({
      id,
      actor,
      comment: body.comment,
      newAttachmentIds: Array.isArray(body.attachmentIds)
        ? body.attachmentIds.map(String)
        : undefined,
    });

    return NextResponse.json({ success: true, bug: rowToDetailDto(updated) });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'SERVER_ERROR';
    const status =
      message === 'REOPEN_EXPIRED' ? 400 : message === 'FORBIDDEN' ? 403 : message === 'NOT_FOUND' ? 404 : 500;
    return NextResponse.json(
      {
        success: false,
        code: message,
        message:
          message === 'REOPEN_EXPIRED'
            ? 'The 48-hour reopen window has passed for this ticket.'
            : 'Failed to reopen ticket.',
      },
      { status }
    );
  }
}