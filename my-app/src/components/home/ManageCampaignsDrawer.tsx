'use client';

import React, { useEffect, useState } from 'react';
import { X, Plus, Trash2 } from 'lucide-react';
import { HallwayCampaign } from '@/types';
import { CAMPAIGN_AUDIENCES, formatCampaignScheduleLine } from '@/lib/campaignSchedule';
import CampaignImageDropzone from './CampaignImageDropzone';

type Props = {
  open: boolean;
  onClose: () => void;
  campaigns: HallwayCampaign[];
  loading?: boolean;
  onToggleLive: (id: string, isActive: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onPublish: (draft: {
    title: string;
    subtitle: string;
    imageUrl: string;
    buttonLink: string;
    startsAt: string;
    endsAt: string;
    audience: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUploadFile: (file: File) => Promise<{ ok: boolean; imageUrl?: string; error?: string }>;
};

const inputClass =
  'w-full px-3 py-2 bg-white dark:bg-surface-muted border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-brand/40';

const emptyDraft = () => ({
  title: '',
  subtitle: '',
  imageUrl: '',
  s3ImageUrl: '',
  buttonLink: '',
  startsAt: '',
  endsAt: '',
  audience: 'All hubs' as string,
});

export default function ManageCampaignsDrawer({
  open,
  onClose,
  campaigns,
  loading,
  onToggleLive,
  onDelete,
  onPublish,
  onUploadFile,
}: Props) {
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  useEffect(() => {
    if (!open) {
      setAddOpen(false);
      setDraft(emptyDraft());
      setError('');
      setPendingFile(null);
    }
  }, [open]);

  if (!open) return null;

  const canPublish = Boolean(draft.s3ImageUrl && draft.title.trim());

  const handleFile = async (file: File) => {
    setPendingFile(file);
    setUploading(true);
    setError('');
    const res = await onUploadFile(file);
    setUploading(false);
    if (!res.ok || !res.imageUrl) {
      const hint =
        res.error?.includes('not configured') || res.error?.includes('AWS')
          ? ' Add AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, S3_BUCKET_NAME, and S3_CAMPAIGN_PREFIX to my-app/.env.local, then restart npm run dev.'
          : '';
      setError((res.error || 'Upload failed') + hint);
      setDraft((d) => ({ ...d, s3ImageUrl: '' }));
      return;
    }
    setDraft((d) => ({ ...d, s3ImageUrl: res.imageUrl! }));
  };

  const handlePublish = async () => {
    if (!canPublish || publishing) return;
    setPublishing(true);
    setError('');
    const res = await onPublish({
      title: draft.title.trim(),
      subtitle: draft.subtitle.trim(),
      imageUrl: draft.s3ImageUrl,
      buttonLink: draft.buttonLink.trim(),
      startsAt: draft.startsAt,
      endsAt: draft.endsAt,
      audience: draft.audience,
    });
    setPublishing(false);
    if (!res.ok) {
      setError(res.error || 'Could not publish');
      return;
    }
    setAddOpen(false);
    setDraft(emptyDraft());
    setPendingFile(null);
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/50"
        aria-label="Close"
        onClick={onClose}
      />
      <aside className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-panel">
        <header className="flex items-start gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-black text-slate-900 dark:text-white">Manage campaigns</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Pause, resume or remove what is showing in the rail.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-3">
          {loading && (
            <p className="text-center text-xs text-slate-500 py-4">Loading…</p>
          )}
          {campaigns.map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-3 border-b border-slate-100 py-3 dark:border-slate-800"
            >
              <div
                className="h-11 w-[4.75rem] shrink-0 rounded-lg bg-slate-200 bg-cover bg-center dark:bg-slate-700"
                style={
                  c.imageUrl
                    ? { backgroundImage: `url(${c.imageUrl})` }
                    : undefined
                }
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                  {c.title}
                </p>
                <p className="text-[11px] text-slate-500">
                  {formatCampaignScheduleLine(c.endsAt, c.audience)}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={c.isActive}
                title="Live / paused"
                onClick={() => void onToggleLive(c.id, !c.isActive)}
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                  c.isActive ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                    c.isActive ? 'left-[1.125rem]' : 'left-0.5'
                  }`}
                />
              </button>
              <button
                type="button"
                title="Delete"
                onClick={() => {
                  if (window.confirm(`Delete “${c.title}”?`)) void onDelete(c.id);
                }}
                className="text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}

          {addOpen ? (
            <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                New campaign
              </p>
              <CampaignImageDropzone
                imageUrl={draft.imageUrl}
                onImageUrl={(url) => setDraft((d) => ({ ...d, imageUrl: url }))}
                onFileSelect={(file) => void handleFile(file)}
                uploading={uploading}
                minHeightClass="min-h-[110px]"
              />
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Campaign title
                <input
                  className={`${inputClass} mt-1`}
                  maxLength={60}
                  value={draft.title}
                  onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                  placeholder="e.g. Year-End Mega Sale"
                />
              </label>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Subtitle (optional)
                <input
                  className={`${inputClass} mt-1`}
                  value={draft.subtitle}
                  onChange={(e) => setDraft((d) => ({ ...d, subtitle: e.target.value }))}
                />
              </label>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Button link (optional)
                <input
                  className={`${inputClass} mt-1`}
                  value={draft.buttonLink}
                  onChange={(e) => setDraft((d) => ({ ...d, buttonLink: e.target.value }))}
                  placeholder="https://…"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Starts
                  <input
                    type="date"
                    className={`${inputClass} mt-1`}
                    value={draft.startsAt}
                    onChange={(e) => setDraft((d) => ({ ...d, startsAt: e.target.value }))}
                  />
                </label>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Ends
                  <input
                    type="date"
                    className={`${inputClass} mt-1`}
                    value={draft.endsAt}
                    onChange={(e) => setDraft((d) => ({ ...d, endsAt: e.target.value }))}
                  />
                </label>
              </div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Audience
                <select
                  className={`${inputClass} mt-1`}
                  value={draft.audience}
                  onChange={(e) => setDraft((d) => ({ ...d, audience: e.target.value }))}
                >
                  {CAMPAIGN_AUDIENCES.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              {error ? <p className="text-xs font-semibold text-rose-600">{error}</p> : null}
              {pendingFile && !draft.s3ImageUrl && !uploading ? (
                <p className="text-xs text-amber-600">Upload the image before publishing.</p>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 py-3 text-xs font-bold text-slate-500 hover:border-brand hover:text-brand dark:border-slate-600"
            >
              <Plus className="h-4 w-4" />
              Add new campaign
            </button>
          )}
        </div>

        {addOpen && (
          <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-surface-muted/30">
            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                setDraft(emptyDraft());
                setError('');
              }}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canPublish || publishing || uploading}
              onClick={() => void handlePublish()}
              className="rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              {publishing ? 'Publishing…' : 'Publish campaign'}
            </button>
          </footer>
        )}
      </aside>
    </div>
  );
}