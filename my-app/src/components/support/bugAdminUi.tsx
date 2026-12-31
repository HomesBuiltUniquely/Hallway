'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BarChart3,
  Bug,
  Calendar,
  Check,
  Copy,
  Layers,
  Save,
  Shield,
  TrendingUp,
  User,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useSupportBugReports } from '../../hooks/useSupportBugReports';
import {
  fetchSupportBugById,
  patchSupportBugViaApi,
} from '../../lib/supportBugApiClient';
import {
  countBugsByModule,
  countBugsByStatus,
  EMPTY_BUG_FILTERS,
  filterBugReports,
  formatBugDateTime,
  normalizeBugTicketId,
  type BugListFilters,
} from '../../lib/bugReportFilters';
import type {
  BugActivityEvent,
  BugDetailOrigin,
  BugReport,
  BugSeverity,
  BugStatus,
} from '../../types/bugs';
import { BUG_ISSUE_TYPE_LABELS, BUG_SEVERITIES, BUG_STATUSES } from '../../types/bugs';
import EmptyState from '../common/EmptyState';
import { HorizontalBars, LineChart } from '../insights/ChartPrimitives';
import {
  BugAdminGate,
  BugHallwaySelect,
  BugPageHeader,
  bugSeverityPickerOptions,
  BugSeverityBadge,
  BugStatusBadge,
} from './bugSharedUi';
import { BugEvidenceGallery } from './employeeBugUi';
import { TERMINAL_OR_DUPLICATE } from '../../lib/supportBugWorkflow';

function isTerminalBugStatus(status: BugStatus): boolean {
  return TERMINAL_OR_DUPLICATE.includes(status);
}

/** Hide Mark as Solved / Mark Duplicate after the ticket is solved or closed. */
function hideSolveDuplicateActions(status: BugStatus): boolean {
  return status === 'Solved' || status === 'Resolved' || status === 'Duplicate';
}

const BUG_FIELD_CLASS =
  'w-full rounded-xl border border-beige bg-surface-muted px-3 py-2 text-xs font-semibold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';


export function BugActivityTimeline({
  events,
}: {
  events: BugActivityEvent[];
}) {
  const ordered = [...events].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
      <h2 className="text-sm font-black text-ink">Activity History</h2>
      {ordered.length === 0 ? (
        <p className="mt-3 text-xs text-ink/50">No activity events are available.</p>
      ) : (
        <ol className="relative mt-5 space-y-5 border-l border-beige pl-1">
          {ordered.map((event) => (
            <li key={event.id} className="relative pl-5">
              <span
                className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand ring-4 ring-white dark:ring-panel"
                aria-hidden
              />
              <div className="min-w-0">
                <p className="text-xs font-bold leading-5 text-ink">{event.summary}</p>
                <p className="mt-1 text-[10px] text-ink/50">
                  {formatBugDateTime(event.at.slice(0, 10), event.at.slice(11, 16))}
                  {event.actor ? ` · ${event.actor}` : ''}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function BugResolutionSummaryCard({ bug }: { bug: BugReport }) {
  const text = bug.resolutionSummary?.trim();
  return (
    <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
      <h2 className="text-sm font-black text-ink">Resolution Summary</h2>
      <div className="mt-3 min-h-[72px] rounded-xl border border-beige bg-surface-muted/80 px-3 py-2.5 text-sm leading-6 text-ink/80">
        {text || (
          <span className="text-ink/45">No resolution summary yet.</span>
        )}
      </div>
      {bug.fixReference?.trim() && (
        <p className="mt-2 text-[11px] text-ink/60">
          <span className="font-bold text-ink">Fix reference: </span>
          {bug.fixReference}
        </p>
      )}
    </section>
  );
}


export function BugEmployeeSupportCard({ bug }: { bug: BugReport }) {
  const hasUpdate = Boolean(bug.superAdminPublicUpdate?.trim());
  const comments = bug.publicComments;
  if (!hasUpdate && comments.length === 0) return null;

  return (
    <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
      <h2 className="text-sm font-black text-ink">Support updates</h2>
      {hasUpdate && (
        <div className="mt-3 rounded-xl border border-beige bg-surface-muted/80 px-3 py-2.5 text-sm leading-6 text-ink/85">
          {bug.superAdminPublicUpdate}
        </div>
      )}
      {comments.length > 0 && (
        <div className={`space-y-2 ${hasUpdate ? 'mt-4' : 'mt-3'}`}>
          {comments.map((c) => (
            <div
              key={c.id}
              className="rounded-xl border border-beige bg-surface-muted/50 px-3 py-2"
            >
              <p className="text-[10px] font-bold text-ink/50">{c.author}</p>
              <p className="mt-1 text-xs leading-5 text-ink">{c.body}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function BugDescriptionCard({ bug }: { bug: BugReport }) {
  const wrong = bug.description?.trim() || bug.whatWentWrong?.trim() || '—';
  return (
    <div className="space-y-4">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            What went wrong
          </p>
          <p className="mt-2 rounded-xl border border-beige bg-surface-muted/50 px-3 py-2.5 text-sm leading-6 text-ink/85">
            {wrong}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Expected behaviour
          </p>
          <p className="mt-2 rounded-xl border border-beige bg-surface-muted/50 px-3 py-2.5 text-sm leading-6 text-ink/85">
            {bug.expectedBehaviour?.trim() || '—'}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Steps to reproduce
          </p>
          <ol className="mt-2 list-decimal space-y-1 rounded-xl border border-beige bg-surface-muted/50 px-3 py-2.5 pl-8 text-sm leading-6 text-ink/85">
            {bug.stepsToReproduce.length === 0 ? (
              <li>—</li>
            ) : (
              bug.stepsToReproduce.map((step) => <li key={step}>{step}</li>)
            )}
          </ol>
        </div>
    </div>
  );
}

function BugModulePill({ module }: { module: BugReport['module'] }) {
  return (
    <span className="inline-flex items-center rounded-md border border-beige bg-surface-muted px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-ink/70">
      {module}
    </span>
  );
}

export type BugDetailBackFrom = BugDetailOrigin | 'employee';

export function BugDetailTopBar({
  from,
  actionMode = 'default',
  trailing,
  onMarkDuplicate,
  onMarkSolved,
  onCancelFlow,
  onSubmitSolve,
  onConfirmDuplicate,
}: {
  from: BugDetailBackFrom;
  actionMode?: 'default' | 'solve' | 'duplicate' | 'none';
  /** Employee actions (e.g. reopen) shown when admin header actions are hidden. */
  trailing?: React.ReactNode;
  onMarkDuplicate?: () => void;
  onMarkSolved?: () => void;
  onCancelFlow?: () => void;
  onSubmitSolve?: () => void;
  onConfirmDuplicate?: () => void;
}) {
  const backHref =
    from === 'employee'
      ? '/support/my-bugs'
      : from === 'all'
        ? '/support/bugs/all'
        : '/support/bugs';
  const backLabel =
    from === 'employee'
      ? 'Back to My Bug Reports'
      : from === 'all'
        ? 'Back to All Bug Reports'
        : 'Back to Bug Action Dashboard';

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <Link
        href={backHref}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-brand hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {backLabel}
      </Link>
      {trailing && <div className="flex flex-wrap justify-end gap-2">{trailing}</div>}
      {actionMode === 'default' && onMarkDuplicate && onMarkSolved && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onMarkDuplicate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-beige bg-white px-3 py-2 text-xs font-bold text-ink hover:bg-surface-muted dark:bg-panel"
          >
            <Copy className="h-3.5 w-3.5" />
            Mark Duplicate
          </button>
          <button
            type="button"
            onClick={onMarkSolved}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3 py-2 text-xs font-bold text-white hover:bg-brand-hover"
          >
            <Check className="h-3.5 w-3.5" />
            Mark as Solved
          </button>
        </div>
      )}
      {actionMode === 'solve' && onCancelFlow && onSubmitSolve && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onCancelFlow}
            className="rounded-xl border border-beige bg-white px-3 py-2 text-xs font-bold text-ink hover:bg-surface-muted dark:bg-panel"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmitSolve}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3 py-2 text-xs font-bold text-white hover:bg-brand-hover"
          >
            <Check className="h-3.5 w-3.5" />
            Save resolution
          </button>
        </div>
      )}
      {actionMode === 'duplicate' && onCancelFlow && onConfirmDuplicate && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onCancelFlow}
            className="rounded-xl border border-beige bg-white px-3 py-2 text-xs font-bold text-ink hover:bg-surface-muted dark:bg-panel"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirmDuplicate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3 py-2 text-xs font-bold text-white hover:bg-brand-hover"
          >
            <Copy className="h-3.5 w-3.5" />
            Confirm duplicate
          </button>
        </div>
      )}
    </div>
  );
}

export function BugSummaryHeroCard({
  bug,
  audience = 'admin',
}: {
  bug: BugReport;
  audience?: 'admin' | 'employee';
}) {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-brand/15 bg-gradient-to-br from-brand/[0.09] via-brand/[0.04] to-white p-5 dark:to-panel">
      <Bug
        className="pointer-events-none absolute -right-4 -top-2 h-28 w-28 text-brand/[0.07]"
        strokeWidth={1.25}
        aria-hidden
      />
      <div className="relative">
        <span className="inline-flex rounded-lg border border-brand/25 bg-white/80 px-2.5 py-1 text-[11px] font-black text-brand dark:bg-panel/80">
          {bug.id}
        </span>
        <h1 className="mt-3 text-2xl font-black tracking-tight text-ink sm:text-[1.75rem]">
          {bug.title}
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <BugSeverityBadge severity={bug.severity} />
          <BugStatusBadge status={bug.status} />
          <BugModulePill module={bug.module} />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-brand/10 pt-4 sm:grid-cols-4">
          {audience === 'admin' ? (
            <p className="space-y-1">
              <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-widest text-ink/45">
                <User className="h-3 w-3" />
                Reporter
              </span>
              <span className="block text-sm font-bold text-ink">{bug.reporter}</span>
            </p>
          ) : (
            <p className="space-y-1">
              <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-widest text-ink/45">
                <Bug className="h-3 w-3" />
                Issue type
              </span>
              <span className="block text-sm font-bold text-ink">
                {BUG_ISSUE_TYPE_LABELS[bug.issueType]}
              </span>
            </p>
          )}
          <p className="space-y-1">
            <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-widest text-ink/45">
              <Calendar className="h-3 w-3" />
              Reported
            </span>
            <span className="block text-sm font-bold text-ink">
              {formatBugDateTime(bug.reportedAt, bug.reportedTime)}
            </span>
          </p>
          <p className="space-y-1">
            <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-widest text-ink/45">
              <Shield className="h-3 w-3" />
              {audience === 'admin' ? 'Actual Severity' : 'Severity'}
            </span>
            <span className="block text-sm font-bold text-ink">{bug.severity}</span>
          </p>
          <p className="space-y-1">
            <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-widest text-ink/45">
              <Layers className="h-3 w-3" />
              Module
            </span>
            <span className="block text-sm font-bold text-ink">{bug.module}</span>
          </p>
        </div>
        {bug.duplicateOf && (
          <p className="mt-4 rounded-xl border border-brand/25 bg-white/70 px-3 py-2 text-xs font-semibold text-ink dark:bg-panel/70">
            Duplicate of{' '}
            <Link
              href={
                audience === 'employee'
                  ? `/support/my-bugs/${bug.duplicateOf}`
                  : `/support/bugs/${bug.duplicateOf}`
              }
              className="font-bold text-brand"
            >
              {bug.duplicateOf}
            </Link>
          </p>
        )}
      </div>
    </section>
  );
}


interface BugTriageDraft {
  severity: BugSeverity;
  status: BugStatus;
  fixReference: string;
  resolutionSummary: string;
  superAdminPublicUpdate: string;
}

function BugTriageForm({
  draft,
  currentStatus,
  error,
  notice,
  onChange,
  onSave,
}: {
  draft: BugTriageDraft;
  currentStatus: BugStatus;
  error: string;
  notice: string;
  onChange: (patch: Partial<BugTriageDraft>) => void;
  onSave: () => void;
}) {
  const terminal = isTerminalBugStatus(currentStatus);
  const fieldsLocked = terminal;
  const statusOptions = terminal
    ? BUG_STATUSES.filter((s) => s === currentStatus)
  : BUG_STATUSES.filter((s) => s !== 'Resolved' && s !== 'Duplicate');

  return (
    <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
      <h2 className="text-sm font-black text-ink">Update & Triage</h2>
      <p className="mt-1 text-[11px] text-ink/55">{notice}</p>
      <div className="mt-4 space-y-3">
        <label className="block space-y-1">
          <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Severity
          </span>
          <BugHallwaySelect
            value={draft.severity}
            disabled={fieldsLocked}
            onChange={(severity) => onChange({ severity })}
            options={bugSeverityPickerOptions()}
          />
        </label>
        <label className="block space-y-1">
          <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
            Status
          </span>
          <BugHallwaySelect
            value={draft.status}
            disabled={fieldsLocked}
            onChange={(status) => onChange({ status })}
            options={statusOptions.map((item) => ({ value: item, label: item }))}
          />
          {terminal && (
            <p className="mt-1 text-[10px] font-semibold text-ink/50">
              Status is locked for resolved or duplicate tickets.
            </p>
          )}
        </label>
        {error && <p className="text-xs font-semibold text-brand">{error}</p>}
        {!terminal && (
          <button
            type="button"
            onClick={onSave}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-brand px-3 py-2.5 text-xs font-bold text-white hover:bg-brand-hover"
          >
            <Save className="h-3.5 w-3.5" />
            Save Changes
          </button>
        )}
      </div>
    </section>
  );
}




function nowStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function appendActivity(
  events: BugActivityEvent[],
  event: Omit<BugActivityEvent, 'id'>
): BugActivityEvent[] {
  return [...events, { ...event, id: `local-${event.type}-${Date.now()}` }];
}

export function BugDetailView({
  bugId,
  from,
}: {
  bugId: string;
  from: BugDetailOrigin;
}) {
  const { currentUser } = useApp();
  const [initial, setInitial] = useState<BugReport | null | undefined>(undefined);
  const backHref = from === 'all' ? '/support/bugs/all' : '/support/bugs';
  const backLabel =
    from === 'all' ? 'Back to All Bug Reports' : 'Back to Bug Action Dashboard';

  useEffect(() => {
    if (!currentUser) return;
    setInitial(undefined);
    fetchSupportBugById(
      {
        name: currentUser.name,
        email: currentUser.email,
        role: currentUser.role,
      },
      bugId
    )
      .then(setInitial)
      .catch(() => setInitial(null));
  }, [currentUser, bugId]);

  if (initial === undefined) {
    return (
      <BugAdminGate>
        <p className="text-sm text-ink/60">Loading…</p>
      </BugAdminGate>
    );
  }

  if (!initial) {
    return (
      <BugAdminGate>
        <div className="space-y-4">
          <Link href={backHref} className="text-xs font-bold text-brand">
            {backLabel}
          </Link>
          <EmptyState
            title="Bug report not found"
            description="This ticket id is not in the bug register."
          />
        </div>
      </BugAdminGate>
    );
  }

  return (
    <BugAdminGate>
      <BugDetailContent key={initial.id} initial={initial} from={from} />
    </BugAdminGate>
  );
}

function BugDetailContent({
  initial,
  from,
}: {
  initial: BugReport;
  from: BugDetailOrigin;
}) {
  const { currentUser } = useApp();
  const [bug, setBug] = useState<BugReport>(initial);
  const [draft, setDraft] = useState<BugTriageDraft>({
    severity: initial.severity,
    status: initial.status,
    fixReference: initial.fixReference,
    resolutionSummary: initial.resolutionSummary,
    superAdminPublicUpdate: initial.superAdminPublicUpdate,
  });
  const [triageError, setTriageError] = useState('');
  const [duplicateId, setDuplicateId] = useState('');
  const [duplicateError, setDuplicateError] = useState('');
  const [showDuplicate, setShowDuplicate] = useState(false);
  const [showSolve, setShowSolve] = useState(false);
  const [solveSummary, setSolveSummary] = useState(initial.resolutionSummary);
  const [solveFix, setSolveFix] = useState(initial.fixReference);
  const [solveError, setSolveError] = useState('');
  const [notice, setNotice] = useState('');
  const terminalTicket = isTerminalBugStatus(bug.status);
  const solveDuplicateLocked = hideSolveDuplicateActions(bug.status);

  const persist = async (next: BugReport): Promise<boolean> => {
    setBug(next);
    try {
      const saved = await patchSupportBugViaApi(
        {
          name: currentUser?.name,
          email: currentUser?.email,
          role: currentUser?.role,
        },
        next.id,
        next
      );
      setBug(saved);
      setDraft({
        severity: saved.severity,
        status: saved.status,
        fixReference: saved.fixReference,
        resolutionSummary: saved.resolutionSummary,
        superAdminPublicUpdate: saved.superAdminPublicUpdate,
      });
      return true;
    } catch {
      setNotice('Could not save changes. Try again.');
      return false;
    }
  };

  const saveTriage = async (
    nextDraft: BugTriageDraft,
    mode: 'save' | 'solve',
    extraEvidence: BugReport['evidence'] = bug.evidence
  ) => {
    if (
      (nextDraft.status === 'Solved' || mode === 'solve') &&
      !nextDraft.resolutionSummary.trim()
    ) {
      setTriageError('Resolution summary is required before marking this ticket solved.');
      return false;
    }

    const stamp = nowStamp();
    let activity = bug.activity;
    if (nextDraft.severity !== bug.severity) {
      activity = appendActivity(activity, {
        type: 'severity_changed',
        at: stamp,
        actor: 'Super Admin',
        summary: `Severity changed from ${bug.severity} to ${nextDraft.severity}.`,
      });
    }
    if (nextDraft.status !== bug.status) {
      activity = appendActivity(activity, {
        type: nextDraft.status === 'Reopened' ? 'reopened' : 'status_changed',
        at: stamp,
        actor: 'Super Admin',
        summary: `Status changed from ${bug.status} to ${nextDraft.status}.`,
      });
    }
    if (
      mode === 'solve' &&
      nextDraft.fixReference.trim() !== bug.fixReference
    ) {
      activity = appendActivity(activity, {
        type: 'fix_reference',
        at: stamp,
        actor: 'Super Admin',
        summary: nextDraft.fixReference.trim()
          ? `Fix reference updated to ${nextDraft.fixReference.trim()}.`
          : 'Fix reference cleared.',
      });
    }

    if (mode === 'solve' || (nextDraft.status === 'Solved' && bug.status !== 'Solved')) {
      activity = appendActivity(activity, {
        type: 'marked_solved',
        at: stamp,
        actor: 'Super Admin',
        summary: 'Bug marked solved. Employee has 48 hours to reopen.',
      });
    }

    if (
      extraEvidence.length > bug.evidence.length &&
      mode === 'solve'
    ) {
      activity = appendActivity(activity, {
        type: 'evidence_added',
        at: stamp,
        actor: 'Super Admin',
        summary: `${extraEvidence.length - bug.evidence.length} resolution screenshot(s) attached.`,
      });
    }

    const next: BugReport = {
      ...bug,
      severity: nextDraft.severity,
      status: mode === 'solve' ? 'Solved' : nextDraft.status,
      fixReference:
        mode === 'solve' ? nextDraft.fixReference.trim() : bug.fixReference,
      resolutionSummary:
        mode === 'solve' ? nextDraft.resolutionSummary.trim() : bug.resolutionSummary,
      superAdminPublicUpdate: bug.superAdminPublicUpdate,
      evidence: extraEvidence,
      activity,
    };
    setTriageError('');
    const ok = await persist(next);
    if (ok) {
      setNotice(mode === 'solve' ? 'Marked as Solved.' : 'Changes saved.');
    }
    return ok;
  };

  const confirmDuplicate = async () => {
    const original = normalizeBugTicketId(duplicateId);
    if (!original) {
      setDuplicateError('Enter the original ticket ID.');
      return;
    }
    if (original === bug.id) {
      setDuplicateError('A ticket cannot be marked as a duplicate of itself.');
      return;
    }
    try {
      await fetchSupportBugById(
        {
          name: currentUser?.name,
          email: currentUser?.email,
          role: currentUser?.role,
        },
        original
      );
    } catch {
      setDuplicateError('That ticket ID was not found.');
      return;
    }
    const stamp = nowStamp();
    const next: BugReport = {
      ...bug,
      status: 'Duplicate',
      duplicateOf: original,
      activity: appendActivity(bug.activity, {
        type: 'marked_duplicate',
        at: stamp,
        actor: 'Super Admin',
        summary: `Marked as duplicate of ${original}.`,
      }),
    };
    setDuplicateError('');
    setShowDuplicate(false);
    const ok = await persist(next);
    if (ok) setNotice(`Marked as duplicate of ${original}.`);
  };

  const openSolve = () => {
    if (solveDuplicateLocked) return;
    setShowSolve(true);
    setShowDuplicate(false);
    setSolveSummary(draft.resolutionSummary);
    setSolveFix(draft.fixReference);
    setSolveError('');
  };

  const cancelSolveFlow = () => {
    setShowSolve(false);
    setSolveError('');
  };

  const cancelDuplicateFlow = () => {
    setShowDuplicate(false);
    setDuplicateError('');
  };

  const submitSolve = () => {
    void (async () => {
      if (!solveSummary.trim()) {
        setSolveError('Resolution summary is required.');
        return;
      }
      setSolveError('');
      const ok = await saveTriage(
        {
          ...draft,
          status: 'Solved',
          resolutionSummary: solveSummary,
          fixReference: solveFix,
        },
        'solve',
        bug.evidence
      );
      if (ok) setShowSolve(false);
    })();
  };

  const topBarMode: 'default' | 'solve' | 'duplicate' = showSolve
    ? 'solve'
    : showDuplicate
      ? 'duplicate'
      : 'default';

  const headerActionMode =
    solveDuplicateLocked && topBarMode === 'default' ? 'none' : topBarMode;

  return (
    <div className="space-y-5">
      <BugDetailTopBar
        from={from}
        actionMode={headerActionMode}
        onMarkDuplicate={() => {
          setShowDuplicate(true);
          setShowSolve(false);
        }}
        onMarkSolved={openSolve}
        onCancelFlow={showSolve ? cancelSolveFlow : cancelDuplicateFlow}
        onSubmitSolve={submitSolve}
        onConfirmDuplicate={() => void confirmDuplicate()}
      />

      {showDuplicate && !solveDuplicateLocked && (
        <div className="rounded-2xl border border-beige bg-white p-4 dark:bg-panel">
          <label className="space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              Original ticket ID
            </span>
            <input
              value={duplicateId}
              onChange={(e) => setDuplicateId(e.target.value)}
              placeholder="e.g. BUG-1043 or 1043"
              className={BUG_FIELD_CLASS}
            />
          </label>
          {duplicateError && (
            <p className="mt-2 text-xs font-semibold text-brand">{duplicateError}</p>
          )}
        </div>
      )}

      {showSolve && !solveDuplicateLocked && (
        <div className="rounded-2xl border border-beige bg-white p-4 dark:bg-panel">
          <p className="text-[11px] text-ink/55">
            Resolution summary is required. Fix reference is optional.
          </p>
          <label className="mt-3 block space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              Resolution Summary
            </span>
            <textarea
              value={solveSummary}
              onChange={(e) => setSolveSummary(e.target.value)}
              rows={3}
              className={BUG_FIELD_CLASS}
            />
          </label>
          <label className="mt-3 block space-y-1">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
              Fix Reference
            </span>
            <input
              value={solveFix}
              onChange={(e) => setSolveFix(e.target.value)}
              placeholder="Optional PR, commit, or release version"
              className={BUG_FIELD_CLASS}
            />
          </label>
          {solveError && (
            <p className="mt-2 text-xs font-semibold text-brand">{solveError}</p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start">
        <div className="space-y-5 lg:col-span-2">
          <BugSummaryHeroCard bug={bug} />
          <BugEvidenceGallery
            evidence={bug.evidence}
            title={`Screenshot / Evidence (${bug.evidence.length})`}
            showViewAll
          />
          <BugDescriptionCard bug={bug} />
        </div>
        <div className="space-y-5">
          <BugTriageForm
            draft={draft}
            currentStatus={bug.status}
            error={triageError}
            notice={notice}
            onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
            onSave={() => void saveTriage(draft, 'save')}
          />
          <BugResolutionSummaryCard bug={bug} />
          <BugActivityTimeline events={bug.activity} />
        </div>
      </div>
    </div>
  );
}




const STATUS_BAR_COLORS: Record<string, string> = {
  Reported: 'bg-brand',
  'Under Review': 'bg-accent-gold',
  'In Progress': 'bg-accent-cyan',
  Solved: 'bg-accent-cyan',
  Resolved: 'bg-ink',
  Reopened: 'bg-brand',
  Duplicate: 'bg-surface-muted',
};

const SUMMARY_CARDS = [
  { key: 'total' as const, label: 'Total Reports', border: 'border-slate-300', valueClass: 'text-ink' },
  { key: 'reported' as const, label: 'Reported Reports', border: 'border-brand/40', valueClass: 'text-brand' },
  { key: 'solved' as const, label: 'Solved Reports', border: 'border-emerald-400', valueClass: 'text-emerald-700' },
  { key: 'reopened' as const, label: 'Reopened Reports', border: 'border-brand', valueClass: 'text-brand' },
];

const DATE_INPUT =
  'w-full rounded-xl border border-beige bg-surface-muted py-2.5 pl-3 pr-10 text-xs font-semibold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';

function datePreset(days: number | null): Pick<BugListFilters, 'dateFrom' | 'dateTo'> {
  if (days == null) return { dateFrom: '', dateTo: '' };
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - days);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { dateFrom: iso(start), dateTo: iso(end) };
}

export function BugReportsAnalyticsView() {
  const { currentUser } = useApp();
  const { reports, loading } = useSupportBugReports(currentUser);
  const [filters, setFilters] = useState<BugListFilters>(EMPTY_BUG_FILTERS);
  const filtered = useMemo(
    () => filterBugReports(reports, filters, ['id', 'title', 'reporter']),
    [reports, filters]
  );
  const counts = useMemo(() => countBugsByStatus(filtered), [filtered]);
  const byModule = useMemo(() => countBugsByModule(filtered), [filtered]);

  const rangeLabel = useMemo(() => {
    if (filters.dateFrom && filters.dateTo) return `${filters.dateFrom} → ${filters.dateTo}`;
    if (filters.dateFrom) return `From ${filters.dateFrom}`;
    if (filters.dateTo) return `Until ${filters.dateTo}`;
    return 'All reports';
  }, [filters.dateFrom, filters.dateTo]);

  const summaryValues = {
    total: filtered.length,
    reported: counts.Reported,
    solved: counts.Solved,
    reopened: counts.Reopened,
  };

  const trendPoints = useMemo(() => {
    const byDate = new Map<string, number>();
    [...filtered]
      .sort((a, b) => a.reportedAt.localeCompare(b.reportedAt))
      .forEach((bug) => {
        const day = bug.reportedAt.slice(0, 10);
        byDate.set(day, (byDate.get(day) || 0) + 1);
      });
    return Array.from(byDate.entries()).map(([label, count]) => ({
      label: label.slice(5),
      count,
    }));
  }, [filtered]);

  const statusBars = [
    { label: 'Reported', value: counts.Reported, color: STATUS_BAR_COLORS.Reported },
    { label: 'Under Review', value: counts['Under Review'], color: STATUS_BAR_COLORS['Under Review'] },
    { label: 'In Progress', value: counts['In Progress'], color: STATUS_BAR_COLORS['In Progress'] },
    { label: 'Solved', value: counts.Solved, color: STATUS_BAR_COLORS.Solved },
    { label: 'Reopened', value: counts.Reopened, color: STATUS_BAR_COLORS.Reopened },
    { label: 'Resolved', value: counts.Resolved, color: STATUS_BAR_COLORS.Resolved },
    { label: 'Duplicate', value: counts.Duplicate, color: STATUS_BAR_COLORS.Duplicate },
  ];

  const moduleBars = byModule.map((row, index) => ({
    label: row.module,
    value: row.count,
    color: index % 2 === 0 ? 'bg-accent-cyan' : 'bg-ink/80',
  }));

  if (loading) {
    return (
      <BugAdminGate>
        <p className="text-sm text-ink/60">Loading reports…</p>
      </BugAdminGate>
    );
  }

  return (
    <BugAdminGate>
      <div className="space-y-5">
        <BugPageHeader
          title="Reports"
          subtitle="Monitor volumes, status mix, and reporting trend across HOWS modules."
        />

        <div className="rounded-2xl border border-beige bg-white p-4 dark:bg-panel">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
              {(['dateFrom', 'dateTo'] as const).map((key) => (
                <label key={key} className="space-y-1">
                  <span className="block text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
                    {key === 'dateFrom' ? 'From date' : 'To date'}
                  </span>
                  <div className="relative">
                    <input
                      type="date"
                      value={filters[key]}
                      onChange={(e) => setFilters((p) => ({ ...p, [key]: e.target.value }))}
                      className={DATE_INPUT}
                    />
                    <Calendar className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
                  </div>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'All dates', days: null },
                { label: 'Last 7 days', days: 7 },
                { label: 'Last 30 days', days: 30 },
                { label: 'Last 90 days', days: 90 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, ...datePreset(p.days) }))}
                  className="rounded-lg border border-beige bg-surface-muted px-3 py-1.5 text-[11px] font-bold text-ink/80 hover:border-brand/40"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {SUMMARY_CARDS.map((card) => (
            <div
              key={card.key}
              className={`rounded-2xl border-2 bg-white p-4 dark:bg-panel ${card.border}`}
            >
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-ink/50">
                {card.label}
              </p>
              <p className={`mt-1 text-2xl font-black ${card.valueClass}`}>
                {summaryValues[card.key]}
              </p>
              <p className="mt-1 text-[10px] font-semibold text-ink/45">{rangeLabel}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
            <div className="flex items-start gap-2">
              <BarChart3 className="mt-0.5 h-4 w-4 text-accent-cyan" aria-hidden />
              <div>
                <h2 className="text-sm font-black text-ink">Reports by status</h2>
                <p className="mt-0.5 text-[11px] text-ink/55">Distribution in the selected range.</p>
              </div>
            </div>
            <div className="mt-5">
              <HorizontalBars items={statusBars} />
            </div>
          </section>
          <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
            <div className="flex items-start gap-2">
              <BarChart3 className="mt-0.5 h-4 w-4 text-accent-cyan" aria-hidden />
              <div>
                <h2 className="text-sm font-black text-ink">Reports by module</h2>
                <p className="mt-0.5 text-[11px] text-ink/55">Volume across HOWS modules.</p>
              </div>
            </div>
            <div className="mt-5">
              {moduleBars.length > 0 ? (
                <HorizontalBars items={moduleBars} />
              ) : (
                <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-beige bg-surface-muted/50">
                  <p className="text-xs text-ink/50">No reports in this date range.</p>
                </div>
              )}
            </div>
          </section>
        </div>

        <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
          <div className="flex items-start gap-2">
            <TrendingUp className="mt-0.5 h-4 w-4 text-accent-cyan" aria-hidden />
            <div>
              <h2 className="text-sm font-black text-ink">Reports trend</h2>
              <p className="mt-0.5 text-[11px] text-ink/55">New reports by reported date.</p>
            </div>
          </div>
          <div className="mt-5 min-h-[168px]">
            {trendPoints.length > 0 ? (
              <LineChart points={trendPoints} valueKey="count" color="#00B0ED" />
            ) : (
              <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-beige bg-surface-muted/50">
                <p className="text-xs text-ink/50">No reports in this date range.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </BugAdminGate>
  );
}