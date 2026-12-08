import { isAdmin } from './permissions';

export type CampaignActor = {
  name?: string;
  email?: string;
  role?: string;
};

export function parseCampaignActor(value: unknown): CampaignActor | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  return {
    name: typeof v.name === 'string' ? v.name : undefined,
    email: typeof v.email === 'string' ? v.email : undefined,
    role: typeof v.role === 'string' ? v.role : undefined,
  };
}

export function assertCampaignAdmin(actor: unknown): CampaignActor {
  const parsed = parseCampaignActor(actor);
  if (!isAdmin(parsed)) {
    throw new Error('FORBIDDEN');
  }
  return parsed!;
}