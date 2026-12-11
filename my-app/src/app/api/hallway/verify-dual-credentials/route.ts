import { NextResponse } from 'next/server';
import { probeDualModulePassword } from '../../../../lib/hallwayModuleAuth';
import { resolveDualModuleIdentity } from '../../../../lib/hallwayLinkedIdentity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function unauthorized() {
  return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
}

/**
 * Ops/staging: probe CRM + Design auth with one password (no session cookies, no hash leakage).
 * Requires header x-hallway-verify-secret when HALLWAY_VERIFY_DUAL_SECRET is set.
 */
export async function POST(request: Request) {
  const expected = String(process.env.HALLWAY_VERIFY_DUAL_SECRET || '').trim();
  if (expected) {
    const provided = String(request.headers.get('x-hallway-verify-secret') || '').trim();
    if (!provided || provided !== expected) return unauthorized();
  }

  try {
    const body = asRecord(await request.json().catch(() => null));
    const identifier = String(body?.identifier || body?.email || body?.username || '').trim();
    const password = String(body?.password || '');
    if (!identifier || !password) {
      return NextResponse.json(
        { ok: false, message: 'identifier and password required' },
        { status: 400 }
      );
    }

    const identity = await resolveDualModuleIdentity(identifier);
    const probe = await probeDualModulePassword(identity, password);

    return NextResponse.json({
      ok: true,
      dualGranted: identity.dualGranted,
      canonicalEmail: identity.canonicalEmail,
      crmOk: probe.crmOk,
      designOk: probe.designOk,
      passwordPairInSync: probe.passwordPairInSync,
    });
  } catch (err) {
    console.error('[hallway/verify-dual-credentials]', err);
    return NextResponse.json({ ok: false, message: 'Verify failed' }, { status: 500 });
  }
}