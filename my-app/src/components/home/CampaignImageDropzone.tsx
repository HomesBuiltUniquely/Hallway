'use client';

import React, { useRef, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { CAMPAIGN_IMAGE_MAX_BYTES } from '@/lib/s3CampaignImages';

const MAX_MB = CAMPAIGN_IMAGE_MAX_BYTES / (1024 * 1024);

type Props = {
  imageUrl: string;
  onImageUrl: (url: string) => void;
  onFileSelect: (file: File) => void;
  uploading?: boolean;
  minHeightClass?: string;
};

export default function CampaignImageDropzone({
  imageUrl,
  onImageUrl,
  onFileSelect,
  uploading,
  minHeightClass = 'min-h-[150px]',
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const loadFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      window.alert('Please choose an image file');
      return;
    }
    if (file.size > CAMPAIGN_IMAGE_MAX_BYTES) {
      window.alert(`Image is larger than ${MAX_MB} MB`);
      return;
    }
    onFileSelect(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onImageUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <label
      className={`relative flex cursor-pointer flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border-2 border-dashed px-3 py-4 text-center transition-colors ${
        dragOver
          ? 'border-brand bg-brand-soft/30'
          : imageUrl
            ? 'border-slate-200 dark:border-slate-700'
            : 'border-slate-300 bg-slate-50/80 dark:border-slate-600 dark:bg-surface-muted/50'
      } ${minHeightClass} ${imageUrl ? 'bg-cover bg-center' : ''}`}
      style={imageUrl ? { backgroundImage: `url(${imageUrl})` } : undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        loadFile(e.dataTransfer.files?.[0]);
      }}
    >
      {!imageUrl && (
        <>
          <ImageIcon className="h-7 w-7 text-slate-400" />
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
            Drag & drop an image, or click to browse
          </span>
          <span className="text-[11px] text-slate-500">
            PNG or JPG · 16:9 works best · max {MAX_MB} MB
          </span>
        </>
      )}
      {imageUrl && (
        <span className="absolute right-2 top-2 rounded-lg bg-white/95 px-2.5 py-1 text-[11px] font-bold text-slate-900 shadow-sm dark:bg-slate-900/90 dark:text-white">
          {uploading ? 'Uploading…' : 'Replace image'}
        </span>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => loadFile(e.target.files?.[0])}
      />
    </label>
  );
}