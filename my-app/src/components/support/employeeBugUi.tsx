'use client';

import React, { useState } from 'react';
import { ImageIcon, Video, X } from 'lucide-react';
import {
  BUG_MODULES,
  type BugEvidence,
  type BugModule,
} from '../../types/bugs';
import type { ReportBugFormFields } from '../../lib/employeeBugs';
import { bugEvidenceMediaKind } from '../../lib/bugEvidenceLimits';
import {
  BugHallwaySelect,
  bugEvidenceImageSrc,
  bugIssueTypePickerOptions,
  bugModulePickerOptions,
  bugSeverityPickerOptions,
} from './bugSharedUi';
import { BugEvidenceEditor } from './bugEvidenceEditor';

const FIELD =
  'mt-1 w-full rounded-xl border border-beige bg-surface-muted px-3 py-2 text-sm text-ink outline-none focus:border-brand';

const EVIDENCE_THUMB_CLASS = 'h-44 w-full rounded-lg object-contain bg-ink/90 sm:h-52';

function BugEvidenceThumbnail({ item }: { item: BugEvidence }) {
  const src = bugEvidenceImageSrc(item);
  const isVideo = bugEvidenceMediaKind(item) === 'video';
  if (isVideo && src) {
    return (
      <video
        src={src}
        controls
        preload="metadata"
        className={EVIDENCE_THUMB_CLASS}
        onClick={(e) => e.stopPropagation()}
      />
    );
  }
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={item.fileName} className={`${EVIDENCE_THUMB_CLASS} object-cover`} />
    );
  }
  return (
    <div className="flex h-32 items-center justify-center rounded-lg border border-dashed border-beige bg-white">
      {isVideo ? (
        <Video className="h-8 w-8 text-ink/40" />
      ) : (
        <ImageIcon className="h-8 w-8 text-ink/40" />
      )}
    </div>
  );
}

function FormLabel({
  children,
  required,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="text-[10px] font-extrabold uppercase tracking-wider text-ink/50">
      {children}
      {required ? <span className="text-brand"> *</span> : null}
    </label>
  );
}

export const EMPTY_BUG_REPORT_FORM: ReportBugFormFields = {
  module: 'CRM',
  title: '',
  issueType: 'functional_bug',
  suggestedSeverity: 'Medium',
  description: '',
  expectedBehaviour: '',
  stepsToReproduce: '',
  evidenceDrafts: [],
};

export default function BugReportForm({
  state,
  onChange,
  moduleOptions = [...BUG_MODULES],
}: {
  state: ReportBugFormFields;
  onChange: (patch: Partial<ReportBugFormFields>) => void;
  moduleOptions?: BugModule[];
}) {
  const moduleLocked = moduleOptions.length === 1;
  return (
    <div className="space-y-4">
      <div>
        <FormLabel required>Issue title</FormLabel>
        <input
          value={state.title}
          onChange={(e) => onChange({ title: e.target.value })}
          className={FIELD}
          placeholder="Short summary of the issue"
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <FormLabel required>Module</FormLabel>
          <BugHallwaySelect
            value={state.module}
            disabled={moduleLocked}
            onChange={(module) => onChange({ module })}
            options={bugModulePickerOptions(moduleOptions)}
            triggerClassName="text-sm"
          />
          {moduleLocked && (
            <p className="mt-1 text-[10px] font-semibold text-ink/50">
              Module is set from your role.
            </p>
          )}
        </div>
        <div>
          <FormLabel required>Issue type</FormLabel>
          <BugHallwaySelect
            value={state.issueType}
            onChange={(issueType) => onChange({ issueType })}
            options={bugIssueTypePickerOptions()}
            triggerClassName="text-sm"
          />
        </div>
      </div>
      <div>
        <FormLabel required>Suggested severity</FormLabel>
        <BugHallwaySelect
          value={state.suggestedSeverity}
          onChange={(suggestedSeverity) => onChange({ suggestedSeverity })}
          options={bugSeverityPickerOptions()}
          triggerClassName="text-sm"
        />
      </div>
      <div>
        <FormLabel required>Description / What went wrong</FormLabel>
        <textarea
          value={state.description}
          onChange={(e) => onChange({ description: e.target.value })}
          rows={4}
          className={FIELD}
        />
      </div>
      <div>
        <FormLabel>Expected behaviour</FormLabel>
        <textarea
          value={state.expectedBehaviour}
          onChange={(e) => onChange({ expectedBehaviour: e.target.value })}
          rows={2}
          placeholder="Optional — what should have happened instead?"
          className={FIELD}
        />
      </div>
      <div>
        <FormLabel required>Steps to reproduce</FormLabel>
        <textarea
          value={state.stepsToReproduce}
          onChange={(e) => onChange({ stepsToReproduce: e.target.value })}
          rows={4}
          className={FIELD}
          placeholder="One step per line"
        />
      </div>
      <div>
        <FormLabel>Screenshots, video / evidence</FormLabel>
        <BugEvidenceEditor
          items={state.evidenceDrafts}
          onChange={(evidenceDrafts) => onChange({ evidenceDrafts })}
        />
      </div>
    </div>
  );
}

export function BugEvidenceGallery({
  evidence,
  title = 'Screenshot / Evidence',
  showViewAll = false,
}: {
  evidence: BugEvidence[];
  title?: string;
  showViewAll?: boolean;
}) {
  const [active, setActive] = useState<BugEvidence | null>(null);
  const [browseAll, setBrowseAll] = useState(false);

  return (
    <section className="rounded-2xl border border-beige bg-white p-5 dark:bg-panel">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-black text-ink">{title}</h2>
        {showViewAll && evidence.length > 0 && (
          <button
            type="button"
            onClick={() => setBrowseAll(true)}
            className="text-[11px] font-bold text-brand hover:underline"
          >
            View All
          </button>
        )}
      </div>
      {evidence.length === 0 ? (
        <div className="mt-3 flex min-h-[160px] items-center justify-center rounded-xl border border-dashed border-beige bg-surface-muted">
          <p className="text-xs text-ink/50">No screenshots, video, or other evidence was attached.</p>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {evidence.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActive(item)}
              className="overflow-hidden rounded-xl border border-beige bg-surface-muted p-2 text-left hover:border-brand/40"
            >
              <BugEvidenceThumbnail item={item} />
              <p className="mt-2 text-xs font-bold text-ink">{item.fileName}</p>
              {item.caption && <p className="mt-1 text-[11px] text-ink/60">{item.caption}</p>}
            </button>
          ))}
        </div>
      )}

      {browseAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-beige bg-white p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-black text-ink">All evidence</p>
              <button
                type="button"
                onClick={() => setBrowseAll(false)}
                className="rounded-lg border border-beige p-1.5 text-ink"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {evidence.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setBrowseAll(false);
                    setActive(item);
                  }}
                  className="overflow-hidden rounded-xl border border-beige bg-surface-muted p-2 text-left hover:border-brand/40"
                >
                  <BugEvidenceThumbnail item={item} />
                  <p className="mt-2 text-xs font-bold text-ink">{item.fileName}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-beige bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-black text-ink">{active.fileName}</p>
                {active.caption && <p className="mt-1 text-xs text-ink/60">{active.caption}</p>}
              </div>
              <button
                type="button"
                onClick={() => setActive(null)}
                className="rounded-lg border border-beige p-1.5 text-ink"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4">
              {bugEvidenceMediaKind(active) === 'video' && bugEvidenceImageSrc(active) ? (
                <video
                  src={bugEvidenceImageSrc(active)}
                  controls
                  className="max-h-[70vh] w-full rounded-xl bg-ink/90"
                />
              ) : bugEvidenceImageSrc(active) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={bugEvidenceImageSrc(active)}
                  alt={active.fileName}
                  className="max-h-[70vh] w-full rounded-xl object-contain"
                />
              ) : (
                <div className="flex min-h-[240px] items-center justify-center rounded-xl border border-dashed border-beige bg-surface-muted">
                  <ImageIcon className="h-10 w-10 text-ink/40" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}