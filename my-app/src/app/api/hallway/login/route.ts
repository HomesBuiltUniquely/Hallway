import { NextResponse } from 'next/server';
import { ensureCelebrationViewerBaselines } from '../../../../lib/celebrations';
import { touchCrmDualPasswordPairOkAt } from '../../../../lib/db';
import { isCrmLoginBlockedByInactive } from '../../../../lib/hallwayCrmLoginEligibility';
import { resolveDualModuleIdentity } from '../../../../lib/hallwayLinkedIdentity';
import {
  CRM_BASE,
  DESIGN_MODULE_BASE_URLS,
  moduleSideStatus,
  tryCrmLogin,
  tryCrmLoginWithIdentifiers,
  tryDesignLogin,
  type ModuleAuthAttempt,
} from '../../../../lib/hallwayModuleAuth';
import { resolveHallwayIdentity } from '../../../../lib/hallwayPortalResolve';
import { isDesignRole } from '../../../../lib/permissions';
import {
  LOGIN_BOTH_UNAVAILABLE,
  LOGIN_CRM_ACCOUNT_INACTIVE,
  LOGIN_CRM_UNAVAILABLE,
  LOGIN_DESIGN_LIMITED_NOTICE,
  LOGIN_DESIGN_UNAVAILABLE,
  LOGIN_ERROR_CODE_CRM_INACTIVE,
  LOGIN_GENERIC,
  LOGIN_INVALID_CREDENTIALS,
  LOGIN_REQUIRED_FIELDS,
  LOGIN_UNAVAILABLE,
} from '../../../../lib/hallwayAuthMessages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const IDENTITY_TIMEOUT_MS = 8000;

function seedCelebrationBaseline(keys: Array<string | number | undefined | null>) {
  const parts = keys.map((k) => String(k || '').trim()).filter(Boolean);
  if (!parts.length) return;
  void ensureCelebrationViewerBaselines(parts).catch(() => undefined);
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function isSalesFamilyRole(role?: string | null): boolean {
  const r = String(role || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return r.includes('PRESALES') || r.includes('SALES') || r === 'CRM_ADMIN' || r === 'SALES_ADMIN';
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function crmInactiveResponse() {
  return NextResponse.json(
    {
      ok: false,
      message: LOGIN_CRM_ACCOUNT_INACTIVE,
      errorCode: LOGIN_ERROR_CODE_CRM_INACTIVE,
    },
    { status: 403 }
  );
}

async function inactiveLoginResponseIfBlocked(
  identifier: string
): Promise<ReturnType<typeof crmInactiveResponse> | null> {
  const trimmed = String(identifier || '').trim();
  if (!trimmed) return null;
  const gate = await isCrmLoginBlockedByInactive(trimmed);
  if (gate.blocked) return crmInactiveResponse();
  return null;
}

async function invalidCredentialsUnlessInactive(
  identifier: string,
  extraKeys: Array<string | undefined | null> = []
) {
  const seen = new Set<string>();
  const candidates = [identifier, ...extraKeys];
  for (const key of candidates) {
    const trimmed = String(key || '').trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    const gate = await isCrmLoginBlockedByInactive(trimmed);
    if (gate.blocked) return crmInactiveResponse();
  }
  return NextResponse.json({ ok: false, message: LOGIN_INVALID_CREDENTIALS }, { status: 401 });
}

function dualLoginNotice(crm: ModuleAuthAttempt, design: ModuleAuthAttempt): string | undefined {
  const c = moduleSideStatus(crm);
  const d = moduleSideStatus(design);
  if (c === 'ok' && d === 'ok') return undefined;
  if (c === 'ok' && d === 'outage') return LOGIN_DESIGN_LIMITED_NOTICE;
  if (c === 'ok' && d === 'authFailed') {
    return 'You\'re signed in on CRM. Design sign-in didn\'t complete — try the Design tile in the app switcher.';
  }
  if (c === 'outage' && d === 'ok') {
    return 'You\'re signed in on Design. CRM is temporarily unavailable — CRM Home and switcher may be limited.';
  }
  if (c === 'authFailed' && d === 'ok') {
    return 'You\'re signed in on Design. CRM credentials could not be verified with this login.';
  }
  return undefined;
}

/**
 * Unified Hallway login — identity-first.
 * Sales/Presales never wait on Design. Designers get Design first, Hub admit if Design is down.
 */
export async function POST(request: Request) {
  try {
    const body = asRecord(await request.json().catch(() => null));
    const identifier = String(body?.email || body?.username || body?.identifier || '').trim();
    const password = String(body?.password || '');
    if (!identifier || !password) {
      return NextResponse.json({ ok: false, message: LOGIN_REQUIRED_FIELDS }, { status: 400 });
    }

    const inactiveEarly = await inactiveLoginResponseIfBlocked(identifier);
    if (inactiveEarly) return inactiveEarly;

    const dualIdentity = await resolveDualModuleIdentity(identifier);

    if (dualIdentity.dualGranted) {
      const [design, crm] = await Promise.all([
        tryDesignLogin(dualIdentity.canonicalEmail, password),
        tryCrmLoginWithIdentifiers(dualIdentity.crmLoginIdentifiers, password),
      ]);

      const crmSt = moduleSideStatus(crm);
      const designSt = moduleSideStatus(design);

      console.warn('[hallway/login] dual-module auth summary', {
        localPart: identifier.includes('@') ? identifier.split('@')[0] : identifier,
        crmSt,
        designSt,
        designBases: DESIGN_MODULE_BASE_URLS,
        crmBase: CRM_BASE,
      });

      if (crmSt !== 'ok' && designSt !== 'ok') {
        if (crm.outage && design.outage) {
          return NextResponse.json({ ok: false, message: LOGIN_UNAVAILABLE }, { status: 503 });
        }
        if (crmSt === 'authFailed' && designSt === 'authFailed') {
          return await invalidCredentialsUnlessInactive(identifier, [
            crm.user?.email,
            dualIdentity.canonicalEmail,
          ]);
        }
        return NextResponse.json({ ok: false, message: LOGIN_UNAVAILABLE }, { status: 503 });
      }

      const inactiveDual = await inactiveLoginResponseIfBlocked(
        String(crm.user?.email || dualIdentity.canonicalEmail || identifier)
      );
      if (inactiveDual) return inactiveDual;

      const portal = crm.ok ? 'crm' : 'design';
      const department = crm.ok ? 'Sales' : 'Design';
      const role =
        dualIdentity.crmUser?.role ||
        (crm.ok && crm.user?.role) ||
        design.user?.role ||
        'ADMIN';
      const displayName =
        crm.user?.name ||
        dualIdentity.crmUser?.full_name ||
        design.user?.name ||
        dualIdentity.crmUsername ||
        identifier;

      seedCelebrationBaseline([
        dualIdentity.canonicalEmail,
        crm.user?.id,
        crm.user?.username,
        design.user?.id,
        identifier,
      ]);

      const passwordPairInSync = crmSt === 'ok' && designSt === 'ok';
      if (passwordPairInSync && dualIdentity.crmUser?.id) {
        void touchCrmDualPasswordPairOkAt(Number(dualIdentity.crmUser.id));
      }

      return NextResponse.json({
        ok: true,
        portal,
        department,
        accessMode: 'dual',
        dualModuleAccess: true,
        defaultHomeFeed: dualIdentity.defaultHomeFeed,
        passwordPairInSync,
        moduleStatus: { crm: crmSt, design: designSt },
        role,
        user: {
          email: dualIdentity.canonicalEmail,
          name: displayName,
          role,
          username: crm.user?.username || dualIdentity.crmUsername,
          id: crm.user?.id ?? dualIdentity.crmUser?.id,
        },
        notice: dualLoginNotice(crm, design),
        designSession:
          design.ok && design.sessionId && design.user
            ? { user: design.user, sessionId: design.sessionId }
            : null,
        crmSession:
          crm.ok && crm.token ? { token: crm.token, user: crm.user } : null,
      });
    }

    const emailGuess = identifier.includes('@') ? identifier : '';
    const usernameGuess = identifier.includes('@') ? identifier.split('@')[0] : identifier;
    const nameGuess = identifier.includes('@') ? '' : identifier;

    const identity = await withTimeout(
      resolveHallwayIdentity({
        email: emailGuess,
        username: usernameGuess,
        name: nameGuess,
        roleHint: null,
      }),
      IDENTITY_TIMEOUT_MS,
      null
    );

    const preferCrm =
      identity?.portal === 'crm' || isSalesFamilyRole(identity?.role);
    const preferDesign =
      !preferCrm &&
      (identity?.portal === 'design' || isDesignRole(identity?.role));

    let design: ModuleAuthAttempt = {
      ok: false,
      status: 0,
      outage: false,
      authFailed: false,
    };
    let crm: ModuleAuthAttempt = {
      ok: false,
      status: 0,
      outage: false,
      authFailed: false,
    };

    const designEmail =
      dualIdentity.canonicalEmail ||
      (identifier.includes('@') ? identifier : emailGuess || identifier);

    if (preferCrm) {
      // Sales / Presales — CRM only. Never call Design (avoids false Design 503).
      crm = await tryCrmLogin(identifier, password);
      // Fallback: If CRM rejects credentials for a non-sales role (e.g. cross-system accounts), try Design before giving up.
      if (crm.authFailed && !isSalesFamilyRole(identity?.role)) {
        design = await tryDesignLogin(designEmail, password);
      }
    } else if (preferDesign) {
      // Design + Hub in parallel so a Design outage does not block Hallway if Hub still auth's.
      const [designResult, crmResult] = await Promise.all([
        tryDesignLogin(designEmail, password),
        tryCrmLogin(identifier, password),
      ]);
      design = designResult;
      crm = crmResult;
    } else {
      const [crmResult, designResult] = await Promise.all([
        tryCrmLogin(identifier, password),
        tryDesignLogin(designEmail, password),
      ]);
      crm = crmResult;
      design = designResult;
    }

    const resolvedIdentity =
      identity ||
      (await withTimeout(
        resolveHallwayIdentity({
          email: design.user?.email || crm.user?.email || emailGuess,
          username: crm.user?.username || usernameGuess,
          name: design.user?.name || crm.user?.name || nameGuess,
          roleHint: design.user?.role || crm.user?.role,
        }),
        IDENTITY_TIMEOUT_MS,
        null
      ));

    const isDesigner =
      (preferDesign ||
        resolvedIdentity?.portal === 'design' ||
        isDesignRole(design.user?.role) ||
        isDesignRole(crm.user?.role) ||
        isDesignRole(resolvedIdentity?.role)) &&
      !isSalesFamilyRole(resolvedIdentity?.role) &&
      !isSalesFamilyRole(crm.user?.role);

    if (design.ok && design.sessionId && design.user) {
      const inactiveDesign = await inactiveLoginResponseIfBlocked(
        String(design.user.email || identifier)
      );
      if (inactiveDesign) return inactiveDesign;

      seedCelebrationBaseline([
        design.user.email,
        design.user.id,
        identifier,
      ]);
      return NextResponse.json({
        ok: true,
        portal: 'design',
        department: 'Design',
        role: design.user.role || resolvedIdentity?.role || 'DESIGNER',
        user: {
          email: design.user.email || identifier,
          name: design.user.name || design.user.email || identifier,
          role: design.user.role || 'DESIGNER',
        },
        designSession: { user: design.user, sessionId: design.sessionId },
        crmSession: null,
      });
    }

    if (crm.ok && crm.token) {
      const inactiveCrmSuccess = await inactiveLoginResponseIfBlocked(
        String(crm.user?.email || identifier)
      );
      if (inactiveCrmSuccess) return inactiveCrmSuccess;

      if (isDesigner && !(design.ok && design.sessionId)) {
        seedCelebrationBaseline([crm.user?.email, crm.user?.id, crm.user?.username, identifier]);
        return NextResponse.json({
          ok: true,
          portal: 'design',
          department: 'Design',
          role: resolvedIdentity?.role || crm.user?.role || 'DESIGNER',
          user: {
            email: crm.user?.email || identifier,
            name: crm.user?.name || crm.user?.username || identifier,
            role: resolvedIdentity?.role || crm.user?.role || 'DESIGNER',
          },
          designSession: null,
          crmSession: {
            token: crm.token,
            user: crm.user,
          },
          notice: design.outage ? LOGIN_DESIGN_LIMITED_NOTICE : undefined,
        });
      }

      seedCelebrationBaseline([
        crm.user?.email,
        crm.user?.id,
        crm.user?.username,
        identifier,
      ]);
      return NextResponse.json({
        ok: true,
        portal: 'crm',
        department: 'Sales',
        role: resolvedIdentity?.role || crm.user?.role || 'SALES_EXECUTIVE',
        user: {
          email: crm.user?.email || identifier,
          name: crm.user?.name || crm.user?.username || identifier,
          role: resolvedIdentity?.role || crm.user?.role || 'SALES_EXECUTIVE',
          username: crm.user?.username,
          id: crm.user?.id,
        },
        designSession: null,
        crmSession: {
          token: crm.token,
          user: crm.user,
        },
      });
    }

    // Failures — credentials first, then outage (never mask wrong password with 503)
    if (preferCrm || isSalesFamilyRole(resolvedIdentity?.role)) {
      if (crm.authFailed) {
        return await invalidCredentialsUnlessInactive(identifier, [crm.user?.email]);
      }
      if (crm.outage) {
        return NextResponse.json({ ok: false, message: LOGIN_CRM_UNAVAILABLE }, { status: 503 });
      }
      return await invalidCredentialsUnlessInactive(identifier, [crm.user?.email]);
    }

    if (isDesigner || preferDesign) {
      // Design portal: CRM 401/403 is expected — never treat it as “wrong password”.
      if (design.authFailed) {
        return await invalidCredentialsUnlessInactive(identifier, [
          design.user?.email,
          crm.user?.email,
        ]);
      }
      if (design.outage && crm.outage) {
        console.warn('[hallway/login] Design + CRM outage', {
          designBases: DESIGN_MODULE_BASE_URLS,
          crmBase: CRM_BASE,
        });
        return NextResponse.json({ ok: false, message: LOGIN_BOTH_UNAVAILABLE }, { status: 503 });
      }
      if (design.outage) {
        console.warn('[hallway/login] Design auth unavailable for design portal user', {
          designBases: DESIGN_MODULE_BASE_URLS,
          crmStatus: crm.status,
          crmOk: crm.ok,
        });
        return NextResponse.json({ ok: false, message: LOGIN_DESIGN_UNAVAILABLE }, { status: 503 });
      }
    }

    if (design.outage && crm.outage) {
      return NextResponse.json({ ok: false, message: LOGIN_BOTH_UNAVAILABLE }, { status: 503 });
    }
    if (crm.outage) {
      return NextResponse.json({ ok: false, message: LOGIN_CRM_UNAVAILABLE }, { status: 503 });
    }
    if (design.outage) {
      return NextResponse.json({ ok: false, message: LOGIN_DESIGN_UNAVAILABLE }, { status: 503 });
    }
    if (design.authFailed || crm.authFailed) {
      return await invalidCredentialsUnlessInactive(identifier, [
        design.user?.email,
        crm.user?.email,
      ]);
    }

    return NextResponse.json(
      { ok: false, message: design.message || crm.message || LOGIN_GENERIC },
      { status: 401 }
    );
  } catch (err) {
    console.error('[hallway/login]', err);
    return NextResponse.json({ ok: false, message: LOGIN_GENERIC }, { status: 500 });
  }
}
