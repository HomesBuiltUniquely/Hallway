const REACTION_TYPES = [
  'thumbsUp',
  'clap',
  'heart',
  'joy',
  'surprised',
  'pray',
  'fire',
  'party',
  'hundred',
  'rocket',
] as const;

function parseByUser(raw: unknown): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object' && parsed.byUser && typeof parsed.byUser === 'object') {
      return { ...(parsed.byUser as Record<string, string>) };
    }
  } catch {
    /* ignore */
  }
  return {};
}

function countsFromByUser(byUser: Record<string, string>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const type of Object.values(byUser)) {
    const t = String(type || '').trim();
    if (!t) continue;
    counts[t] = (counts[t] || 0) + 1;
  }
  return counts;
}

/** Later blobs win per viewer key (last-wins merge). */
export function mergeAnnouncementReactionsJson(
  ...blobs: Array<unknown | null | undefined>
): Record<string, unknown> {
  const byUser: Record<string, string> = {};
  for (const raw of blobs) {
    Object.assign(byUser, parseByUser(raw));
  }
  const fromUsers = countsFromByUser(byUser);
  const stored: Record<string, unknown> = { byUser };
  for (const k of REACTION_TYPES) {
    stored[k] = fromUsers[k] || 0;
  }
  return stored;
}