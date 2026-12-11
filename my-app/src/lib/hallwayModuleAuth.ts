import 'server-only';

import bcrypt from 'bcryptjs';
import { getPool } from './db';
import { passwordPairInSync as computePasswordPairInSync } from './hallwayDualModulePolicy';
import {
  LOGIN_CRM_UNAVAILABLE,
  LOGIN_DESIGN_UNAVAILABLE,
  LOGIN_INVALID_CREDENTIALS,
} from './hallwayAuthMessages';

function stripSlash(url: string) {
  return url.replace(/\/$/, '');
}

const DESIGN_API_CANONICAL = 'https://api.hubinterior.com';

function normalizeDesignApiBase(raw: string): string {
  const trimmed = stripSlash(String(raw || '').trim());
  if (!trimmed) return DESIGN_API_CANONICAL;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    if (host === 'design.hubinterior.com' || host === 'www.design.hubinterior.com') {
      return DESIGN_API_CANONICAL;
    }
  } catch {
    /* ignore */
  }
  return trimmed;
}

export const DESIGN_MODULE_BASE_URLS = Array.from(
  new Set(
    [
      process.env.DESIGN_MODULE_BASE_URL,
      process.env.DESIGN_API_URL,
      DESIGN_API_CANONICAL,
    ]
      .filter(Boolean)
      .map((u) => normalizeDesignApiBase(String(u)))
  )
);

export const CRM_BASE = stripSlash(
  process.env.CRM_API_PROXY_TARGET ||
    process.env.NEXT_PUBLIC_CRM_API_URL ||
    'https://hows.hubinterior.com'
);

const DESIGN_AUTH_TIMEOUT_MS = 12000;
const CRM_AUTH_TIMEOUT_MS = 8000;

export type ModuleAuthAttempt = {
  ok: boolean;
  status: number;
  outage: boolean;
  authFailed: boolean;
  user?: {
    email?: string;
    name?: string;
    username?: string;
    role?: string;
    id?: number | string;
  } | null;
  sessionId?: string | null;
  token?: string | null;
  message?: string;
  baseUrl?: string;
};

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

async function designPasswordMatches(stored: string, plain: string): Promise<boolean> {
  if (!stored) return false;
  if (stored === plain) return true;
  if (stored.startsWith('$2')) {
    try {
      return await bcrypt.compare(plain, stored);
    } catch {
      return false;
    }
  }
  return false;
}

async function tryDesignLoginOnce(
  baseUrl: string,
  email: string,
  password: string
): Promise<ModuleAuthAttempt> {
  try {
    const local = email.includes('@') ? email.split('@')[0] : email;
    const emailValue = email.includes('@') ? email : `${email}@hubinterior.com`;
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: emailValue, username: local, password }),
      signal: AbortSignal.timeout(DESIGN_AUTH_TIMEOUT_MS),
      cache: 'no-store',
    });
    const data = asRecord(await res.json().catch(() => null));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        outage: res.status >= 500 || res.status === 404,
        authFailed: res.status === 401,
        baseUrl,
        message: res.status >= 500 ? LOGIN_DESIGN_UNAVAILABLE : LOGIN_INVALID_CREDENTIALS,
      };
    }
    const user = asRecord(data?.user) || data;
    const sessionId =
      (typeof data?.sessionId === 'string' && data.sessionId) ||
      (typeof data?.session_id === 'string' && data.session_id) ||
      (typeof data?.token === 'string' && data.token) ||
      null;
    if (!user || !sessionId) {
      return {
        ok: false,
        status: 502,
        outage: true,
        authFailed: false,
        baseUrl,
        message: LOGIN_DESIGN_UNAVAILABLE,
      };
    }
    return {
      ok: true,
      status: 200,
      outage: false,
      authFailed: false,
      baseUrl,
      sessionId,
      user: {
        email: typeof user.email === 'string' ? user.email : email,
        name: typeof user.name === 'string' ? user.name : undefined,
        role: typeof user.role === 'string' ? user.role : 'DESIGNER',
        id: (user.id as number | string | undefined) ?? undefined,
      },
    };
  } catch {
    return {
      ok: false,
      status: 503,
      outage: true,
      authFailed: false,
      baseUrl,
      message: LOGIN_DESIGN_UNAVAILABLE,
    };
  }
}

async function tryDesignLoginFromDb(email: string, password: string): Promise<ModuleAuthAttempt> {
  const emailValue = email.includes('@') ? email.trim() : `${email.trim()}@hubinterior.com`;
  const designDb = process.env.DESIGN_DB_NAME || 'DesignMod';
  try {
    const pool = getPool();
    const [rows]: any = await pool.query(
      `SELECT id, email, name, role, password
       FROM ${designDb}.users
       WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))
       LIMIT 1`,
      [emailValue]
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) {
      return {
        ok: false,
        status: 401,
        outage: false,
        authFailed: true,
        baseUrl: 'design_db',
        message: LOGIN_INVALID_CREDENTIALS,
      };
    }
    const stored = String(row.password ?? '');
    const passwordOk = await designPasswordMatches(stored, password);
    if (!passwordOk) {
      return {
        ok: false,
        status: 401,
        outage: false,
        authFailed: true,
        baseUrl: 'design_db',
        message: LOGIN_INVALID_CREDENTIALS,
      };
    }
    const sessionId = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
    await pool.query(`INSERT INTO ${designDb}.sessions (id, user_id, created_at) VALUES (?, ?, ?)`, [
      sessionId,
      row.id,
      new Date(),
    ]);
    return {
      ok: true,
      status: 200,
      outage: false,
      authFailed: false,
      baseUrl: 'design_db',
      sessionId,
      user: {
        email: String(row.email || emailValue),
        name: typeof row.name === 'string' ? row.name : undefined,
        role: typeof row.role === 'string' ? row.role : 'DESIGNER',
        id: row.id,
      },
    };
  } catch {
    return {
      ok: false,
      status: 503,
      outage: true,
      authFailed: false,
      baseUrl: 'design_db',
      message: LOGIN_DESIGN_UNAVAILABLE,
    };
  }
}

export async function tryDesignLogin(email: string, password: string): Promise<ModuleAuthAttempt> {
  const attempts: ModuleAuthAttempt[] = [];
  for (const base of DESIGN_MODULE_BASE_URLS) {
    const attempt = await tryDesignLoginOnce(base, email, password);
    attempts.push(attempt);
    if (attempt.ok) return attempt;
  }

  if (attempts.length === 0) {
    return {
      ok: false,
      status: 503,
      outage: true,
      authFailed: false,
      message: LOGIN_DESIGN_UNAVAILABLE,
    };
  }

  const allAuthFailed = attempts.every((a) => a.authFailed);
  if (allAuthFailed) {
    const dbAttempt = await tryDesignLoginFromDb(email, password);
    if (dbAttempt.ok) return dbAttempt;
    if (dbAttempt.authFailed) return dbAttempt;
    return attempts[attempts.length - 1];
  }

  const anyOutage = attempts.some((a) => a.outage);
  if (anyOutage) {
    const dbAttempt = await tryDesignLoginFromDb(email, password);
    if (dbAttempt.ok || dbAttempt.authFailed) return dbAttempt;
    return attempts.find((a) => a.outage) || dbAttempt;
  }

  return attempts[attempts.length - 1];
}

async function tryCrmLoginOnce(
  username: string,
  password: string,
  email?: string
): Promise<ModuleAuthAttempt> {
  try {
    const res = await fetch(`${CRM_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        password,
        ...(email ? { email } : {}),
      }),
      signal: AbortSignal.timeout(CRM_AUTH_TIMEOUT_MS),
      cache: 'no-store',
    });
    const data = asRecord(await res.json().catch(() => null));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        outage: res.status >= 500,
        authFailed: res.status === 401 || res.status === 400,
        message: res.status >= 500 ? LOGIN_CRM_UNAVAILABLE : LOGIN_INVALID_CREDENTIALS,
      };
    }
    const token =
      (typeof data?.token === 'string' && data.token) ||
      (typeof asRecord(data?.data)?.token === 'string' && String(asRecord(data?.data)?.token)) ||
      null;
    const userRaw = asRecord(data?.user) || asRecord(asRecord(data?.data)?.user);
    if (!token) {
      return {
        ok: false,
        status: 502,
        outage: true,
        authFailed: false,
        message: LOGIN_CRM_UNAVAILABLE,
      };
    }
    return {
      ok: true,
      status: 200,
      outage: false,
      authFailed: false,
      token,
      user: userRaw
        ? {
            email: typeof userRaw.email === 'string' ? userRaw.email : undefined,
            name:
              (typeof userRaw.fullName === 'string' && userRaw.fullName) ||
              (typeof userRaw.name === 'string' && userRaw.name) ||
              (typeof userRaw.username === 'string' && userRaw.username) ||
              undefined,
            username: typeof userRaw.username === 'string' ? userRaw.username : undefined,
            role:
              (typeof userRaw.role === 'string' && userRaw.role) ||
              (typeof userRaw.userRole === 'string' && userRaw.userRole) ||
              undefined,
            id: (userRaw.id as number | string | undefined) ?? undefined,
          }
        : { username },
    };
  } catch {
    return {
      ok: false,
      status: 503,
      outage: true,
      authFailed: false,
      message: LOGIN_CRM_UNAVAILABLE,
    };
  }
}

export async function tryCrmLogin(identifier: string, password: string): Promise<ModuleAuthAttempt> {
  const email = identifier.includes('@') ? identifier : '';
  const local = identifier.includes('@') ? identifier.split('@')[0] : identifier;
  const first = await tryCrmLoginOnce(identifier, password, email || undefined);
  if (first.ok || first.outage) return first;
  if (local && local !== identifier) {
    const second = await tryCrmLoginOnce(local, password, email || undefined);
    if (second.ok || second.outage) return second;
    if (second.authFailed) return second;
  }
  return first;
}

export async function tryCrmLoginWithIdentifiers(
  identifiers: string[],
  password: string
): Promise<ModuleAuthAttempt> {
  let last: ModuleAuthAttempt = {
    ok: false,
    status: 401,
    outage: false,
    authFailed: true,
    message: LOGIN_INVALID_CREDENTIALS,
  };
  for (const id of identifiers) {
    const attempt = await tryCrmLogin(id, password);
    if (attempt.ok || attempt.outage) return attempt;
    last = attempt;
  }
  return last;
}

export type ModuleSideStatus = 'ok' | 'authFailed' | 'outage';

export function moduleSideStatus(attempt: ModuleAuthAttempt): ModuleSideStatus {
  if (attempt.ok) return 'ok';
  if (attempt.outage) return 'outage';
  return 'authFailed';
}

export async function probeDualModulePassword(
  identity: { canonicalEmail: string; crmLoginIdentifiers: string[] },
  password: string
): Promise<{
  crmOk: boolean;
  designOk: boolean;
  passwordPairInSync: boolean;
  crm: ModuleAuthAttempt;
  design: ModuleAuthAttempt;
}> {
  const [design, crm] = await Promise.all([
    tryDesignLogin(identity.canonicalEmail, password),
    tryCrmLoginWithIdentifiers(identity.crmLoginIdentifiers, password),
  ]);
  const crmOk = crm.ok;
  const designOk = design.ok;
  return {
    crmOk,
    designOk,
    passwordPairInSync: computePasswordPairInSync(crmOk, designOk),
    crm,
    design,
  };
}