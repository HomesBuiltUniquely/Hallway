'use client';

import React from 'react';
import type { HallwayHomeFeedSource } from '../../lib/hallwayHomeFeed';

/** CRM | Design segment — matches Today / My Actions scope toggle strips (not a separate control). */
export function HomeFeedSourceToggle({
  value,
  onChange,
  variant = 'today',
}: {
  value: HallwayHomeFeedSource;
  onChange: (v: HallwayHomeFeedSource) => void;
  variant?: 'today' | 'actions';
}) {
  const active =
    variant === 'actions'
      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
      : 'bg-brand-soft text-brand shadow-xs';

  return (
    <>
      <button
        type="button"
        onClick={() => onChange('crm')}
        title="CRM corridor — schedules and actions from Hub CRM"
        className={`px-2 py-1 rounded-md transition-all cursor-pointer ${
          value === 'crm' ? active : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
        }`}
      >
        CRM
      </button>
      <button
        type="button"
        onClick={() => onChange('design')}
        title="Design corridor — schedules and actions from Design module"
        className={`px-2 py-1 rounded-md transition-all cursor-pointer ${
          value === 'design' ? active : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
        }`}
      >
        Design
      </button>
    </>
  );
}