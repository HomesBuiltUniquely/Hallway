'use client';

import { useCallback, useEffect, useState } from 'react';
import type { BugReport } from '../types/bugs';
import { fetchSupportBugList, listItemDtoToBugReport } from '../lib/supportBugApiClient';

export function useSupportBugReports(actor?: {
  name?: string;
  email?: string;
  role?: string;
} | null) {
  const [reports, setReports] = useState<BugReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!actor?.email && !actor?.name) {
      setReports([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await fetchSupportBugList(actor);
      setReports(data.items.map(listItemDtoToBugReport));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load bug reports.');
      setReports([]);
    } finally {
      setLoading(false);
    }
  }, [actor]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { reports, loading, error, refresh };
}