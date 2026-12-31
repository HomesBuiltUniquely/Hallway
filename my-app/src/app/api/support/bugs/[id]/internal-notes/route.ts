import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { assertBugAdmin, parseSupportBugActor, reporterIdFromActor } from '@/lib/bugApiAuth';
import {
  appendInternalNote,
  getSupportBugReportById,
  rowToAdminDetailDto,
} from '@/lib/supportBugReportsDb';
import type { BugActivityEventDto } from '@/types/supportBugApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as { actor?: unknown; body?: string };
    const actor = parseSupportBugActor(body.actor);
    if (!actor) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'Actor context is required.' },
        { status: 401 }
      );
    }
    assertBugAdmin(actor);

    const text = String(body.body || '').trim();
    if (!text) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Note body is required.' },
        { status: 400 }
      );
    }

    const existing = await getSupportBugReportById(id);
    if (!existing) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Bug report not found.' },
        { status: 404 }
      );
    }

    const authorId = reporterIdFromActor(actor);
    const authorName = (actor.name || 'Super Admin').trim();
    const stamp = new Date().toISOString();
    const activity = JSON.parse(existing.activity as string) as BugActivityEventDto[];
    activity.push({
      id: randomUUID(),
      type: 'internal_note',
      at: stamp,
      actorName: authorName,
      summary: 'Internal note added.',
    });

    const updated = await appendInternalNote({
      id,
      authorId,
      authorName,
      body: text,
      activity,
    });

    return NextResponse.json({ success: true, bug: rowToAdminDetailDto(updated) });
  } catch (err: unknown) {
    const status = err instanceof Error && err.message === 'FORBIDDEN' ? 403 : 500;
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to add internal note.' },
      { status }
    );
  }
}