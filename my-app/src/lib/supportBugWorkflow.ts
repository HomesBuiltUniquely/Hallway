import { randomUUID } from 'node:crypto';
import type { ApiBugStatus, BugActivityEventDto } from '../types/supportBugApi';

const REOPEN_MS = 48 * 60 * 60 * 1000;

export function reopenDeadlineFromSolvedAt(solvedAt: Date): Date {
  return new Date(solvedAt.getTime() + REOPEN_MS);
}

export function mysqlDatetime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function parseMysqlDatetime(dt: string | null): Date | null {
  if (!dt) return null;
  const normalized = dt.includes('T') ? dt : dt.replace(' ', 'T');
  const d = new Date(normalized.endsWith('Z') ? normalized : `${normalized}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function canEmployeeReopen(status: string, reopenDeadlineAt: string | null): boolean {
  if (status !== 'Solved') return false;
  const deadline = parseMysqlDatetime(reopenDeadlineAt);
  if (!deadline) return false;
  return Date.now() < deadline.getTime();
}

export function autoResolvedActivity(atIso: string): BugActivityEventDto {
  return {
    id: randomUUID(),
    type: 'auto_resolved',
    at: atIso,
    actorName: 'System',
    summary: 'Ticket automatically marked Resolved after the 48-hour reopen window.',
  };
}

export const TERMINAL_OR_DUPLICATE: ApiBugStatus[] = ['Resolved', 'Duplicate'];