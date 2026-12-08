'use client';

import React, { useState } from 'react';
import { Settings } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { isAdmin, isSuperAdmin } from '../../lib/permissions';
import ManageCampaignsDrawer from './ManageCampaignsDrawer';
import CampaignPeekCarousel from './CampaignPeekCarousel';
import CampaignCoverFlowViewer from './CampaignCoverFlowViewer';

type WidgetCampaignProps = {
  variant?: 'default' | 'homeRail';
};

export default function WidgetCampaign({ variant = 'default' }: WidgetCampaignProps) {
  const {
    currentUser,
    campaigns,
    campaignsLoading,
    createCampaign,
    updateCampaign,
    deleteCampaign,
    uploadCampaignImage,
  } = useApp();
  const [manageOpen, setManageOpen] = useState(false);
  const [manageList, setManageList] = useState(campaigns);
  const [manageLoading, setManageLoading] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);

  const canEdit = isAdmin(currentUser) || isSuperAdmin(currentUser);
  const liveCampaigns = campaigns.filter((c) => c.isActive);
  const liveCount = liveCampaigns.length;
  const isHomeRail = variant === 'homeRail';

  const loadManageList = async () => {
    setManageLoading(true);
    try {
      const res = await fetch(
        `/api/campaign?manage=1&actor=${encodeURIComponent(
          JSON.stringify({
            name: currentUser?.name,
            email: currentUser?.email,
            role: currentUser?.role,
          })
        )}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.campaigns)) {
        setManageList(
          data.campaigns.map((c: Record<string, unknown>) => ({
            id: String(c.id),
            title: String(c.title || ''),
            subtitle: String(c.subtitle || ''),
            imageUrl: String(c.imageUrl || ''),
            buttonLink: String(c.buttonLink || ''),
            startsAt: String(c.startsAt || ''),
            endsAt: String(c.endsAt || ''),
            audience: String(c.audience || 'All hubs'),
            sortOrder: Number(c.sortOrder) || 0,
            isActive: c.isActive !== false,
          }))
        );
      }
    } finally {
      setManageLoading(false);
    }
  };

  const openManage = () => {
    setManageOpen(true);
    void loadManageList();
  };

  if (!canEdit && liveCount === 0) return null;

  const shellClass = isHomeRail
    ? 'flex shrink-0 flex-col rounded-2xl border border-slate-200 bg-white p-2 shadow-xs dark:border-slate-800 dark:bg-panel'
    : 'rounded-2xl border border-slate-200 bg-white p-3 shadow-xs dark:border-slate-800 dark:bg-panel';

  return (
    <>
      <div className={shellClass}>
        <div className="mb-1.5 flex shrink-0 items-center gap-2">
          <span className="text-[11px] font-extrabold tracking-wider text-slate-800 dark:text-slate-200">
            ACTIVE CAMPAIGNS
          </span>
          {liveCount > 0 && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500 dark:bg-slate-800">
              {liveCount}
            </span>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={openManage}
              className="ml-auto flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:border-brand hover:text-brand dark:border-slate-700 dark:text-slate-300"
            >
              <Settings className="h-3 w-3" />
              Manage
            </button>
          )}
        </div>

        {campaignsLoading && liveCount === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">Loading…</p>
        ) : liveCount === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">No active campaigns</p>
        ) : (
          <CampaignPeekCarousel
            campaigns={liveCampaigns}
            hideDetails
            onOpenCampaign={(i) => {
              setViewerIndex(i);
              setViewerOpen(true);
            }}
          />
        )}
      </div>

      <CampaignCoverFlowViewer
        open={viewerOpen}
        campaigns={liveCampaigns}
        initialIndex={viewerIndex}
        onClose={() => setViewerOpen(false)}
      />

      {canEdit && (
        <ManageCampaignsDrawer
          open={manageOpen}
          onClose={() => setManageOpen(false)}
          campaigns={manageOpen ? manageList : campaigns}
          loading={manageLoading}
          onToggleLive={async (id, isActive) => {
            await updateCampaign(id, { isActive });
            await loadManageList();
          }}
          onDelete={async (id) => {
            await deleteCampaign(id);
            await loadManageList();
          }}
          onUploadFile={(file) => uploadCampaignImage(file)}
          onPublish={async (draft) => {
            const res = await createCampaign({
              title: draft.title,
              subtitle: draft.subtitle,
              imageUrl: draft.imageUrl,
              buttonLink: draft.buttonLink,
              startsAt: draft.startsAt,
              endsAt: draft.endsAt,
              audience: draft.audience,
              isActive: true,
            });
            if (res.ok) await loadManageList();
            return res;
          }}
        />
      )}
    </>
  );
}
