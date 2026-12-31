import { NextResponse } from 'next/server';
import { assertBugAdmin, assertEmployeeReporter, parseSupportBugActor } from '@/lib/bugApiAuth';
import { canAccessBugAdmin } from '@/lib/bugAccess';
import type { SupportBugActorDto } from '@/types/supportBugApi';

export function authorizeBugEvidenceUpload(actorRaw: unknown): SupportBugActorDto | NextResponse {
  const actor = parseSupportBugActor(actorRaw);
  if (!actor) {
    return NextResponse.json(
      { success: false, code: 'UNAUTHORIZED', message: 'Actor context is required.' },
      { status: 401 }
    );
  }
  if (canAccessBugAdmin(actor)) {
    try {
      assertBugAdmin(actor);
    } catch {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Access denied.' },
        { status: 403 }
      );
    }
    return actor;
  }
  try {
    assertEmployeeReporter(actor);
  } catch {
    return NextResponse.json(
      { success: false, code: 'FORBIDDEN', message: 'Only employees or Super Admin may upload evidence.' },
      { status: 403 }
    );
  }
  return actor;
}