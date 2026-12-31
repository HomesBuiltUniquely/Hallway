import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { canAccessBugAdmin } from '@/lib/bugAccess';
import {
  assertEmployeeReporter,
  parseSupportBugActor,
  reporterIdFromActor,
} from '@/lib/bugApiAuth';
import {
  appendPublicComment,
  getSupportBugReportById,
  rowToAdminDetailDto,
  rowToDetailDto,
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
    const text = String(body.body || '').trim();
    if (!text) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Comment body is required.' },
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

    const isAdmin = canAccessBugAdmin(actor);
    if (!isAdmin) {
      assertEmployeeReporter(actor);
      if (existing.reporter_id !== reporterIdFromActor(actor)) {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', message: 'Access denied.' },
          { status: 403 }
        );
      }
    }

    const authorId = reporterIdFromActor(actor);
    const authorName = (actor.name || actor.email || (isAdmin ? 'Super Admin' : 'Employee')).trim();
    const stamp = new Date().toISOString();
    const activity = JSON.parse(existing.activity as string) as BugActivityEventDto[];
    activity.push({
      id: randomUUID(),
      type: 'public_comment',
      at: stamp,
      actorName: authorName,
      summary: 'Public comment added.',
    });

    const updated = await appendPublicComment({
      id,
      authorId,
      authorName,
      body: text,
      activity,
    });

    const bug = isAdmin ? rowToAdminDetailDto(updated) : rowToDetailDto(updated);
    return NextResponse.json({ success: true, bug });
  } catch (err: unknown) {
    console.error('POST comments failed:', err);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to add comment.' },
      { status: 500 }
    );
  }
}