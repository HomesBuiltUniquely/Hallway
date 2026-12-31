import { canAccessBugAdmin, canAccessBugEmployee } from './bugAccess';
import type { SupportBugActorDto } from '../types/supportBugApi';

export function parseSupportBugActor(value: unknown): SupportBugActorDto | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  return {
    name: typeof v.name === 'string' ? v.name : undefined,
    email: typeof v.email === 'string' ? v.email : undefined,
    role: typeof v.role === 'string' ? v.role : undefined,
  };
}

export function reporterIdFromActor(actor: SupportBugActorDto): string {
  return (actor.email || actor.name || 'unknown').trim().toLowerCase();
}

export function assertEmployeeReporter(actor: SupportBugActorDto): SupportBugActorDto {
  if (canAccessBugAdmin(actor)) {
    const err = new Error('FORBIDDEN_ADMIN');
    throw err;
  }
  if (!canAccessBugEmployee(actor)) {
    const err = new Error('FORBIDDEN');
    throw err;
  }
  return actor;
}

export function assertBugAdmin(actor: SupportBugActorDto): SupportBugActorDto {
  if (!canAccessBugAdmin(actor)) {
    throw new Error('FORBIDDEN');
  }
  return actor;
}