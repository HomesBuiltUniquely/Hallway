'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Bug, Plus } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useSupportBugReports } from '../../../hooks/useSupportBugReports';
import type { BugDetailOrigin, BugReport } from '../../../types/bugs';
import { employeeBugDetailHref } from '../../../lib/bugAccess';
import {
  EMPTY_BUG_FILTERS,
  EMPTY_EMPLOYEE_BUG_FILTERS,
  employeeBugKpiKeyFromStatus,
  employeeBugKpiStatusFilter,
  filterBugReports,
  filterEmployeeBugReports,
  formatBugDateTime,
  type BugListFilters,
  type EmployeeBugKpiKey,
  type EmployeeBugListFilters,
} from '../../../lib/bugReportFilters';
import {
  defaultReportBugModule,
  reportBugModuleOptions,
} from '../../../lib/bugReportModules';
import { validateReportBugForm } from '../../../lib/employeeBugs';
import {
  fetchSupportBugById,
  reopenBugViaApi,
  reportBugViaApi,
} from '../../../lib/supportBugApiClient';
import { uploadEvidenceDrafts } from '../../../components/support/bugEvidenceEditor';
import { BugActionDashboard } from '../../../components/support/bugActionDashboard';
import {
  BugActivityTimeline,
  BugDescriptionCard,
  BugDetailTopBar,
  BugDetailView,
  BugEmployeeSupportCard,
  BugResolutionSummaryCard,
  BugReportsAnalyticsView,
  BugSummaryHeroCard,
} from '../../../components/support/bugAdminUi';
import {
  BugAdminGate,
  BugEmployeeGate,
  BugFilterBar,
  EmployeeBugFilterBar,
  BugKpiRow,
  BugPageHeader,
  BugReportsTable,
  countBugDashboardKpis,
} from '../../../components/support/bugSharedUi';
import BugReportForm, { EMPTY_BUG_REPORT_FORM } from '../../../components/support/employeeBugUi';
import { BugEvidenceEditor } from '../../../components/support/bugEvidenceEditor';
import EmptyState from '../../../components/common/EmptyState';
import { BugEvidenceGallery } from '../../../components/support/employeeBugUi';

function supportSlug(params: { slug?: string | string[] }): string[] {
  const raw = params.slug;
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

export default function SupportBugRoutesPage() {
  return (
    <Suspense fallback={<p className="text-sm text-ink/60">Loading…</p>}>
      <SupportBugRoutesContent />
    </Suspense>
  );
}

function SupportBugRoutesContent() {
  const params = useParams();
  const slug = supportSlug(params as { slug?: string | string[] });

  if (slug[0] === 'my-bugs') {
    if (slug[1] === 'report') return <MyBugsReportRedirect />;
    if (slug.length >= 2 && slug[1]) return <EmployeeBugDetailRoute bugId={slug[1]} />;
    return <MyBugsHome />;
  }

  if (slug[0] === 'bugs') {
    if (slug.length === 1) return <BugResolutionCenterPage />;
    if (slug[1] === 'all') return <AllBugReportsPage />;
    if (slug[1] === 'reports') return <BugReportsAnalyticsView />;
    if (slug.length >= 2 && slug[1]) return <AdminBugDetailRoute bugId={slug[1]} />;
  }

  return (
    <EmptyState
      title="Page not found"
      description="This Support & QA route is not available."
    />
  );
}

function MyBugsReportRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/support/my-bugs?view=report');
  }, [router]);
  return <p className="text-sm text-ink/60">Redirecting…</p>;
}

function AdminBugDetailRoute({ bugId }: { bugId: string }) {
  const searchParams = useSearchParams();
  const from: BugDetailOrigin = searchParams.get('from') === 'all' ? 'all' : 'center';
  return <BugDetailView bugId={bugId} from={from} />;
}

function MyBugsHome() {
  const searchParams = useSearchParams();
  if (searchParams.get('view') === 'report') return <ReportBugSection />;
  return <MyBugReportsList />;
}


function BugResolutionCenterPage() {
  const { currentUser } = useApp();
  const { reports, loading, error, refresh } = useSupportBugReports(currentUser);

  return (
    <BugAdminGate>
      <BugActionDashboard
        reports={reports}
        loading={loading}
        error={error}
        onRefresh={refresh}
      />
    </BugAdminGate>
  );
}
const PAGE_SIZE = 8;

function AllBugReportsPage() {
  const { currentUser } = useApp();
  const { reports, loading, error } = useSupportBugReports(currentUser);
  const [filters, setFilters] = useState<BugListFilters>(EMPTY_BUG_FILTERS);
  const [page, setPage] = useState(1);
  const kpis = useMemo(() => countBugDashboardKpis(reports), [reports]);
  const activeKpiKey = useMemo(
    () => employeeBugKpiKeyFromStatus(filters.status),
    [filters.status]
  );
  const filtered = useMemo(
    () => filterBugReports(reports, filters, ['id', 'title', 'reporter']),
    [reports, filters]
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  return (
    <BugAdminGate>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">
            All Bug Reports
          </h1>
          <p className="mt-1 text-xs text-ink/60 sm:text-sm">
            Complete register of reported bugs across modules.
          </p>
        </div>
        <BugKpiRow
          counts={kpis}
          activeKpiKey={activeKpiKey}
          onKpiClick={(key: EmployeeBugKpiKey) => {
            setFilters((prev) => ({
              ...prev,
              status:
                employeeBugKpiKeyFromStatus(prev.status) === key
                  ? 'All'
                  : employeeBugKpiStatusFilter(key),
            }));
            setPage(1);
          }}
        />
        <BugFilterBar
          filters={filters}
          onChange={(patch) => {
            setFilters((prev) => ({ ...prev, ...patch }));
            setPage(1);
          }}
          searchPlaceholder="Search by ticket ID, heading or reporter"
          showDateRange
          layout="dashboard"
        />
        {loading ? (
          <p className="text-sm text-ink/60">Loading bug reports…</p>
        ) : error ? (
          <p className="text-sm font-semibold text-brand">{error}</p>
        ) : (
          <BugReportsTable reports={pageRows} from="all" variant="admin" />
        )}
        <div className="flex flex-col gap-3 rounded-2xl border border-beige bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:bg-panel">
          <p className="text-xs font-semibold text-ink/60">
            Showing {pageRows.length} of {filtered.length} reports
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-beige px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-xs font-bold text-ink">
              Page {currentPage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-beige px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </BugAdminGate>
  );
}
function MyBugReportsList() {
  const { currentUser } = useApp();
  const { reports, loading, error } = useSupportBugReports(currentUser);
  const [filters, setFilters] = useState<EmployeeBugListFilters>(EMPTY_EMPLOYEE_BUG_FILTERS);
  const [page, setPage] = useState(1);
  const kpis = useMemo(() => countBugDashboardKpis(reports), [reports]);
  const activeKpiKey = useMemo(
    () => employeeBugKpiKeyFromStatus(filters.status),
    [filters.status]
  );
  const filtered = useMemo(
    () => filterEmployeeBugReports(reports, filters),
    [reports, filters]
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  return (
    <BugEmployeeGate>
      <div className="space-y-5">
        <BugPageHeader
          title="My Bug Reports"
          subtitle="Track and follow up on issues you have reported."
          action={
            <Link
              href="/support/my-bugs?view=report"
              className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white shadow-2xs"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Report a Bug
            </Link>
          }
        />
        <BugKpiRow
          counts={kpis}
          activeKpiKey={activeKpiKey}
          onKpiClick={(key: EmployeeBugKpiKey) => {
            setFilters((prev) => ({
              ...prev,
              status:
                employeeBugKpiKeyFromStatus(prev.status) === key
                  ? 'All'
                  : employeeBugKpiStatusFilter(key),
            }));
            setPage(1);
          }}
        />
        <EmployeeBugFilterBar
          filters={filters}
          onChange={(patch) => {
            setFilters((prev) => ({ ...prev, ...patch }));
            setPage(1);
          }}
          searchPlaceholder="Search by Bug ID or heading"
        />
        {loading ? (
          <p className="text-sm text-ink/60">Loading your bug reports…</p>
        ) : error ? (
          <p className="text-sm font-semibold text-brand">{error}</p>
        ) : reports.length === 0 ? (
          <div className="rounded-2xl border border-beige bg-white px-6 py-12 text-center dark:bg-panel">
            <p className="text-sm font-semibold text-ink/70">No bug reports yet.</p>
            <Link
              href="/support/my-bugs?view=report"
              className="mt-4 inline-flex rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white"
            >
              Report a Bug
            </Link>
          </div>
        ) : (
          <BugReportsTable reports={pageRows} variant="employee" />
        )}
        {reports.length > 0 && !loading && !error && (
          <div className="flex flex-col gap-3 rounded-2xl border border-beige bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:bg-panel">
            <p className="text-xs font-semibold text-ink/60">
              Showing {pageRows.length} of {filtered.length} reports
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-beige px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-xs font-bold text-ink">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-beige px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </BugEmployeeGate>
  );
}

function ReportBugSection() {
  const { currentUser } = useApp();
  const reporterCtx = useMemo(
    () =>
      currentUser
        ? {
            name: currentUser.name,
            email: currentUser.email,
            role: currentUser.role,
            department: currentUser.department,
            dualModuleAccess: currentUser.dualModuleAccess,
          }
        : null,
    [currentUser]
  );
  const moduleOptions = useMemo(
    () => reportBugModuleOptions(reporterCtx),
    [reporterCtx]
  );
  const initialForm = useMemo(
    () => ({
      ...EMPTY_BUG_REPORT_FORM,
      module: defaultReportBugModule(reporterCtx),
    }),
    [reporterCtx]
  );
  const [form, setForm] = useState(initialForm);
  useEffect(() => {
    setForm(initialForm);
  }, [initialForm]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState('');
  const [successTicket, setSuccessTicket] = useState<string | null>(null);

  const submit = async () => {
    const err = validateReportBugForm(form);
    if (err) {
      setError(err);
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    setError('');
    setSubmitStatus('');
    try {
      const uploads = await uploadEvidenceDrafts(currentUser, form.evidenceDrafts, {
        onProgress: (p) => setSubmitStatus(p.label),
      });
      setSubmitStatus('Saving report…');
      const response = await reportBugViaApi(
        currentUser,
        form,
        uploads.map((u) => u.id)
      );
      setSuccessTicket(response.bug.id);
    } catch (apiErr: unknown) {
      const message =
        apiErr instanceof Error ? apiErr.message : 'Could not submit bug report.';
      setError(
        message.startsWith('Evidence upload failed') || message.includes('MB')
          ? message
          : `Report save failed: ${message}`
      );
    } finally {
      setSubmitting(false);
      setSubmitStatus('');
    }
  };

  if (successTicket) {
    return (
      <BugEmployeeGate>
        <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-beige bg-white p-8 text-center dark:bg-panel">
          <p className="text-sm font-bold text-brand">Report submitted successfully</p>
          <p className="text-2xl font-black text-ink">{successTicket}</p>
          <p className="text-xs text-ink/60">
            Status: Reported — visible in My Bug Reports and the Super Admin queue.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Link
              href={employeeBugDetailHref(successTicket)}
              className="rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white"
            >
              View ticket
            </Link>
            <Link
              href="/support/my-bugs"
              className="rounded-xl border border-beige px-5 py-2.5 text-sm font-bold text-ink"
            >
              My Bug Reports
            </Link>
          </div>
        </div>
      </BugEmployeeGate>
    );
  }

  return (
    <BugEmployeeGate>
      <div className="mx-auto max-w-3xl space-y-5 pb-24">
        <Link href="/support/my-bugs" className="text-xs font-bold text-brand hover:underline">
          ← Back to My Bug Reports
        </Link>
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Bug className="h-6 w-6" aria-hidden />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">Report a Bug</h1>
            <p className="mt-1 text-xs text-ink/60 sm:text-sm">
              Found something that isn&apos;t working? Tell us what happened.
            </p>
          </div>
        </div>
        <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
          <BugReportForm
            state={form}
            moduleOptions={moduleOptions}
            onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
          />
        </section>
        {submitStatus && submitting ? (
          <p className="text-xs font-semibold text-ink/70" aria-live="polite">
            {submitStatus}
          </p>
        ) : null}
        {error && (
          <p
            className="rounded-lg border border-brand/25 bg-brand/5 px-3 py-2 text-sm font-semibold leading-relaxed text-brand"
            role="alert"
          >
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link
            href="/support/my-bugs"
            className="inline-flex justify-center rounded-xl border border-beige bg-white px-6 py-2.5 text-sm font-bold text-ink hover:bg-surface-muted"
          >
            Cancel
          </Link>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={submitting}
            className="inline-flex justify-center rounded-xl bg-brand px-8 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {submitting ? submitStatus || 'Submitting…' : 'Submit Report'}
          </button>
        </div>
      </div>
    </BugEmployeeGate>
  );
}
function EmployeeBugDetailRoute({ bugId }: { bugId: string }) {
  const { currentUser } = useApp();
  const [sample, setSample] = useState<BugReport | null | undefined>(undefined);

  useEffect(() => {
    if (!currentUser) return;
    setSample(undefined);
    fetchSupportBugById(
      {
        name: currentUser.name,
        email: currentUser.email,
        role: currentUser.role,
      },
      bugId
    )
      .then(setSample)
      .catch(() => setSample(null));
  }, [currentUser, bugId]);

  if (sample === undefined) {
    return (
      <BugEmployeeGate>
        <p className="text-sm text-ink/60">Loading…</p>
      </BugEmployeeGate>
    );
  }
  if (!sample) {
    return (
      <BugEmployeeGate>
        <div className="space-y-4">
          <Link href="/support/my-bugs" className="text-xs font-bold text-brand">
            Back to My Bug Reports
          </Link>
          <EmptyState
            title="Bug report not found"
            description="This ticket is not in your reports or does not belong to your account."
          />
        </div>
      </BugEmployeeGate>
    );
  }

  return (
    <BugEmployeeGate>
      <EmployeeBugDetailContent key={`${sample.id}-${sample.lastUpdatedAt}`} initial={sample} />
    </BugEmployeeGate>
  );
}

function canReopenBug(bug: BugReport): boolean {
  if (bug.status !== 'Solved' || !bug.reopenDeadlineAt) return false;
  const deadline = new Date(bug.reopenDeadlineAt.replace(' ', 'T'));
  return !Number.isNaN(deadline.getTime()) && Date.now() < deadline.getTime();
}

function EmployeeBugDetailContent({ initial }: { initial: BugReport }) {
  const { currentUser } = useApp();
  const [bug, setBug] = useState<BugReport>(initial);
  const [reopenOpen, setReopenOpen] = useState(false);
  const actor = {
    name: currentUser.name,
    email: currentUser.email,
    role: currentUser.role,
  };

  const publicActivity = bug.activity.filter((e) => e.type !== 'internal_note');

  return (
    <div className="space-y-5">
      <BugDetailTopBar
        from="employee"
        actionMode="none"
        trailing={
          canReopenBug(bug) ? (
            <button
              type="button"
              onClick={() => setReopenOpen(true)}
              className="inline-flex items-center rounded-xl bg-brand px-3 py-2 text-xs font-bold text-white hover:bg-brand-hover"
            >
              Reopen ticket
            </button>
          ) : undefined
        }
      />

      {reopenOpen && (
        <ReopenTicketModal
          bugId={bug.id}
          ticketLabel={bug.id}
          actor={actor}
          onClose={() => setReopenOpen(false)}
          onSuccess={(saved) => {
            setBug(saved);
            setReopenOpen(false);
          }}
        />
      )}

      {bug.status === 'Solved' && (
        <div className="rounded-2xl border border-accent-cyan/50 bg-accent-cyan/10 p-4">
          <p className="text-sm font-bold text-ink">
            This issue was marked solved. You can reopen it within 48 hours if the problem persists.
          </p>
          {bug.reopenDeadlineAt && (
            <p className="mt-1 text-xs text-ink/70">
              Reopen deadline:{' '}
              {formatBugDateTime(
                bug.reopenDeadlineAt.slice(0, 10),
                bug.reopenDeadlineAt.slice(11)
              )}
            </p>
          )}
          {!canReopenBug(bug) && (
            <p className="mt-2 text-xs font-semibold text-ink/60">
              The reopen window has ended or this ticket was auto-resolved.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start">
        <div className="space-y-5 lg:col-span-2">
          <BugSummaryHeroCard bug={bug} audience="employee" />
          <BugEvidenceGallery
            evidence={bug.evidence}
            title={`Screenshot / Evidence (${bug.evidence.length})`}
            showViewAll
          />
          <BugDescriptionCard bug={bug} />
        </div>
        <div className="space-y-5">
          <BugResolutionSummaryCard bug={bug} />
          <BugEmployeeSupportCard bug={bug} />
          <BugActivityTimeline events={publicActivity} />
        </div>
      </div>
    </div>
  );
}

function ReopenTicketModal({
  bugId,
  ticketLabel,
  actor,
  onClose,
  onSuccess,
}: {
  bugId: string;
  ticketLabel: string;
  actor: { name?: string; email?: string; role?: string };
  onClose: () => void;
  onSuccess: (bug: BugReport) => void;
}) {
  const [comment, setComment] = useState('');
  const [drafts, setDrafts] = useState(EMPTY_BUG_REPORT_FORM.evidenceDrafts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [busyStatus, setBusyStatus] = useState('');

  const submit = async () => {
    setBusy(true);
    setError('');
    setBusyStatus('');
    try {
      const uploads = await uploadEvidenceDrafts(actor, drafts, {
        onProgress: (p) => setBusyStatus(p.label),
      });
      setBusyStatus('Reopening ticket…');
      const saved = await reopenBugViaApi(actor, bugId, {
        comment,
        attachmentIds: uploads.map((u) => u.id),
      });
      onSuccess(saved);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Could not reopen ticket.';
      setError(
        message.startsWith('Evidence upload failed') || message.includes('MB')
          ? message
          : `Reopen failed: ${message}`
      );
    } finally {
      setBusy(false);
      setBusyStatus('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-beige bg-white p-5">
        <h2 className="text-lg font-black text-ink">Reopen ticket</h2>
        <p className="mt-1 text-xs text-ink/60">Ticket {ticketLabel}</p>
        <label className="mt-4 block text-[10px] font-extrabold uppercase text-ink/50">
          Why is the issue still happening? (optional)
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded-xl border border-beige bg-surface-muted px-3 py-2 text-sm"
          />
        </label>
        <div className="mt-4">
          <p className="text-[10px] font-extrabold uppercase text-ink/50">New screenshots (optional)</p>
          <BugEvidenceEditor items={drafts} onChange={setDrafts} />
        </div>
        {busyStatus && busy ? (
          <p className="mt-2 text-xs font-semibold text-ink/70" aria-live="polite">
            {busyStatus}
          </p>
        ) : null}
        {error ? (
          <p
            className="mt-2 rounded-lg border border-brand/25 bg-brand/5 px-3 py-2 text-xs font-semibold leading-relaxed text-brand"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-beige py-2 text-xs font-bold text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="flex-1 rounded-xl bg-brand py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {busy ? busyStatus || 'Reopening…' : 'Reopen'}
          </button>
        </div>
      </div>
    </div>
  );
}

