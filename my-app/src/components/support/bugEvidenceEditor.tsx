'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ClipboardPaste,
  Link2,
  Pencil,
  Redo2,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import type { BugEvidenceAnnotation } from '../../types/bugs';
import type {
  BugEvidenceUploadMetadataDto,
  SupportBugActorDto,
} from '../../types/supportBugApi';
import type { EvidenceDraft } from '../../lib/employeeBugs';
import { drawAnnotationShape as drawShape } from '../../lib/bugEvidenceDraw';
import {
  BUG_EVIDENCE_MULTIPART_CHUNK_BYTES,
  bugEvidenceMediaKind,
  inferBugEvidenceContentType,
  isBugEvidenceAllowedMime,
  isBugEvidenceVideoMime,
  shouldUseBugEvidencePresignedUpload,
} from '../../lib/bugEvidenceLimits';
import {
  evidenceInvalidTypeMessage,
  evidenceUploadApiError,
  validateEvidenceBlobForUpload,
} from '../../lib/bugEvidenceUploadMessages';
import { useApp } from '../../context/AppContext';

export type { EvidenceDraft };

type Tool = 'highlight' | 'blur' | 'rectangle' | 'arrow' | 'text' | 'pencil' | 'select';

type Shape = BugEvidenceAnnotation & { _draft?: boolean };

type EditorSnapshot = {
  shapes: Shape[];
  previewUrl: string;
  blob: Blob;
  annotations: BugEvidenceAnnotation[];
};

const TOOL_BTN =
  'rounded-lg border border-beige px-2 py-1.5 text-[10px] font-bold uppercase tracking-wide';

function randomId() {
  return `ann-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = url;
  });
}

function pointerPos(canvas: HTMLCanvasElement, e: React.PointerEvent) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (e.clientX - rect.left) * scaleX,
    y: (e.clientY - rect.top) * scaleY,
  };
}

async function flattenImage(
  imageUrl: string,
  shapes: BugEvidenceAnnotation[],
  width: number,
  height: number
): Promise<Blob> {
  const img = await loadImage(imageUrl);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(img, 0, 0, width, height);
  for (const shape of shapes) {
    if (shape.type === 'blur' && shape.width && shape.height) {
      const sx = Math.max(0, Math.floor(shape.x));
      const sy = Math.max(0, Math.floor(shape.y));
      const sw = Math.min(Math.floor(shape.width), width - sx);
      const sh = Math.min(Math.floor(shape.height), height - sy);
      if (sw < 1 || sh < 1) continue;
      const patch = ctx.getImageData(sx, sy, sw, sh);
      const d = patch.data;
      const block = 12;
      for (let py = 0; py < sh; py += block) {
        for (let px = 0; px < sw; px += block) {
          let r = 0;
          let g = 0;
          let b = 0;
          let n = 0;
          for (let dy = 0; dy < block && py + dy < sh; dy++) {
            for (let dx = 0; dx < block && px + dx < sw; dx++) {
              const i = ((py + dy) * sw + (px + dx)) * 4;
              r += d[i];
              g += d[i + 1];
              b += d[i + 2];
              n++;
            }
          }
          r = Math.round(r / n);
          g = Math.round(g / n);
          b = Math.round(b / n);
          for (let dy = 0; dy < block && py + dy < sh; dy++) {
            for (let dx = 0; dx < block && px + dx < sw; dx++) {
              const i = ((py + dy) * sw + (px + dx)) * 4;
              d[i] = r;
              d[i + 1] = g;
              d[i + 2] = b;
            }
          }
        }
      }
      ctx.putImageData(patch, sx, sy);
    } else {
      drawShape(ctx, shape);
    }
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Export failed'))), 'image/png');
  });
}

async function blobFromImageUrl(
  url: string,
  actor?: SupportBugActorDto
): Promise<Blob> {
  const trimmed = url.trim();
  if (actor?.email || actor?.name) {
    try {
      const res = await fetch('/api/support/bugs/evidence/import-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, actor }),
      });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) return blob;
      }
    } catch {
      /* fall through */
    }
  }
  try {
    const res = await fetch(trimmed, { mode: 'cors' });
    if (res.ok) {
      const blob = await res.blob();
      if (blob.type.startsWith('image/')) return blob;
    }
  } catch {
    /* fall through to canvas */
  }
  const img = await loadImage(trimmed);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not read image');
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('Could not convert image');
  return blob;
}

function SingleEvidenceEditor({
  draft,
  onChange,
  onRemove,
}: {
  draft: EvidenceDraft;
  onChange: (next: EvidenceDraft) => void;
  onRemove: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const flattenGen = useRef(0);
  const baselineRef = useRef<EditorSnapshot | null>(null);
  const [tool, setTool] = useState<Tool>('rectangle');
  const [shapes, setShapes] = useState<Shape[]>(draft.annotations);
  const [strokePoints, setStrokePoints] = useState<{ x: number; y: number }[] | null>(null);
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const [drag, setDrag] = useState<{ start: { x: number; y: number }; end: { x: number; y: number } } | null>(null);
  const [dims, setDims] = useState({ w: 640, h: 360 });

  const shapesRef = useRef(shapes);
  const draftRef = useRef(draft);
  shapesRef.current = shapes;
  draftRef.current = draft;

  if (baselineRef.current === null) {
    baselineRef.current = {
      shapes: [],
      previewUrl: draft.previewUrl,
      blob: draft.blob,
      annotations: [],
    };
  }

  const snapshot = useCallback((): EditorSnapshot => {
    const currentShapes = shapesRef.current;
    const currentDraft = draftRef.current;
    const clean = currentShapes.map(({ _draft, ...rest }) => rest);
    return {
      shapes: currentShapes.map((s) => ({ ...s })),
      previewUrl: currentDraft.previewUrl,
      blob: currentDraft.blob,
      annotations: clean.map((a) => ({ ...a })),
    };
  }, []);

  const applySnapshot = (snap: EditorSnapshot) => {
    setShapes(snap.shapes);
    const currentDraft = draftRef.current;
    onChange({
      ...currentDraft,
      previewUrl: snap.previewUrl,
      blob: snap.blob,
      annotations: snap.annotations,
    });
  };

  const paint = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = await loadImage(draft.previewUrl);
    const w = Math.min(720, img.naturalWidth);
    const h = Math.round((img.naturalHeight / img.naturalWidth) * w);
    canvas.width = w;
    canvas.height = h;
    setDims({ w, h });
    ctx.drawImage(img, 0, 0, w, h);
    shapes.forEach((s) => drawShape(ctx, s));
    if (strokePoints && strokePoints.length > 1) {
      const strokePreview: Shape = {
        id: 'stroke-preview',
        type: 'freehand',
        x: strokePoints[0].x,
        y: strokePoints[0].y,
        points: strokePoints,
        color: '#EF0101',
        _draft: true,
      };
      drawShape(ctx, strokePreview);
    }
    if (drag && tool !== 'select' && tool !== 'text' && tool !== 'pencil') {
      const { start, end } = drag;
      const x = Math.min(start.x, end.x);
      const y = Math.min(start.y, end.y);
      const type =
        tool === 'arrow'
          ? 'arrow'
          : tool === 'blur'
            ? 'blur'
            : tool === 'highlight'
              ? 'highlight'
              : 'rectangle';
      const preview: Shape = {
        id: 'preview',
        type,
        x: type === 'arrow' ? start.x : x,
        y: type === 'arrow' ? start.y : y,
        width: type === 'arrow' ? end.x - start.x : Math.abs(end.x - start.x),
        height: type === 'arrow' ? end.y - start.y : Math.abs(end.y - start.y),
        color: tool === 'highlight' ? '#EBD457' : type === 'blur' ? '#32261C' : '#EF0101',
        _draft: true,
      };
      drawShape(ctx, preview);
    }
  }, [draft.previewUrl, shapes, drag, tool, strokePoints]);

  useEffect(() => {
    void paint().catch(() => {
      /* canvas repaint failed (e.g. transient image load) */
    });
  }, [paint]);

  const commitShapes = (next: Shape[]) => {
    const prev = snapshot();
    setUndoStack((s) => [...s, prev]);
    setRedoStack([]);
    setShapes(next);
    const baseDraft = draftRef.current;
    const clean = next.map(({ _draft, ...rest }) => rest);
    const gen = ++flattenGen.current;
    void (async () => {
      try {
        const blob = await flattenImage(baseDraft.previewUrl, clean, dims.w, dims.h);
        if (gen !== flattenGen.current) return;
        const url = URL.createObjectURL(blob);
        onChange({
          ...baseDraft,
          previewUrl: url,
          blob,
          annotations: clean,
          annotationSpace: { width: dims.w, height: dims.h },
        });
        setShapes([]);
      } catch {
        if (gen !== flattenGen.current) return;
        onChange({ ...baseDraft, annotations: clean });
        setShapes(clean);
      }
    })();
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || tool === 'select') return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = pointerPos(canvas, e);
    if (tool === 'pencil') {
      setStrokePoints([{ x, y }]);
      return;
    }
    if (tool === 'text') {
      const text = window.prompt('Annotation text')?.trim();
      if (!text) return;
      commitShapes([
        ...shapes,
        { id: randomId(), type: 'text', x, y, color: '#32261C', text },
      ]);
      return;
    }
    setDrag({ start: { x, y }, end: { x, y } });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (strokePoints) {
      const end = pointerPos(canvas, e);
      setStrokePoints((pts) => (pts ? [...pts, end] : pts));
      return;
    }
    if (!drag) return;
    const end = pointerPos(canvas, e);
    setDrag({ start: drag.start, end });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (tool === 'pencil' && strokePoints && strokePoints.length > 1) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const pts = strokePoints;
      setStrokePoints(null);
      const first = pts[0];
      commitShapes([
        ...shapes,
        {
          id: randomId(),
          type: 'freehand',
          x: first.x,
          y: first.y,
          points: pts,
          color: '#EF0101',
        },
      ]);
      return;
    }
    if (!drag || tool === 'select' || tool === 'text') return;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const { start, end } = drag;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const width = Math.abs(end.x - start.x);
    const height = Math.abs(end.y - start.y);
    setDrag(null);
    if (width < 4 && height < 4) return;
    const type =
      tool === 'arrow'
        ? 'arrow'
        : tool === 'blur'
          ? 'blur'
          : tool === 'highlight'
            ? 'highlight'
            : 'rectangle';
    commitShapes([
      ...shapes,
      {
        id: randomId(),
        type,
        x: type === 'arrow' ? start.x : x,
        y: type === 'arrow' ? start.y : y,
        width: type === 'arrow' ? end.x - start.x : width,
        height: type === 'arrow' ? end.y - start.y : height,
        color: type === 'highlight' ? '#EBD457' : type === 'blur' ? '#32261C' : '#EF0101',
      },
    ]);
  };

  const undo = () => {
    flattenGen.current += 1;
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    const redoSnap = snapshot();
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((redo) => [...redo, redoSnap]);
    applySnapshot(prev);
  };

  const redo = () => {
    flattenGen.current += 1;
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    const undoSnap = snapshot();
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((undo) => [...undo, undoSnap]);
    applySnapshot(next);
  };

  const hasEdits = () => {
    const baseline = baselineRef.current;
    const d = draftRef.current;
    if (!baseline) return false;
    return (
      undoStack.length > 0 ||
      shapes.length > 0 ||
      d.annotations.length > 0 ||
      d.previewUrl !== baseline.previewUrl
    );
  };

  const removeAllEdits = () => {
    const baseline = baselineRef.current;
    if (!baseline || !hasEdits()) return;
    flattenGen.current += 1;
    setStrokePoints(null);
    setDrag(null);
    const prev = snapshot();
    setUndoStack((s) => [...s, prev]);
    setRedoStack([]);
    applySnapshot({
      ...baseline,
      shapes: [],
      annotations: [],
    });
    setShapes([]);
  };

  return (
    <div className="space-y-3 rounded-xl border border-beige bg-white p-3 dark:bg-panel">
      <div className="flex flex-wrap gap-2">
        {(['highlight', 'blur', 'rectangle', 'arrow', 'text'] as Tool[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTool(t)}
            className={`${TOOL_BTN} ${tool === t ? 'border-brand bg-brand/10 text-brand' : 'text-ink'}`}
          >
            {t}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setTool('pencil')}
          className={`inline-flex items-center gap-1 ${TOOL_BTN} ${tool === 'pencil' ? 'border-brand bg-brand/10 text-brand' : 'text-ink'}`}
          title="Freehand draw"
        >
          <Pencil className="h-3 w-3" />
          draw
        </button>
        <button
          type="button"
          onClick={() => undo()}
          disabled={!undoStack.length}
          className={TOOL_BTN}
        >
          <Undo2 className="inline h-3 w-3" /> Undo
        </button>
        <button
          type="button"
          onClick={() => redo()}
          disabled={!redoStack.length}
          className={TOOL_BTN}
        >
          <Redo2 className="inline h-3 w-3" /> Redo
        </button>
        <button
          type="button"
          onClick={removeAllEdits}
          disabled={!hasEdits()}
          className={TOOL_BTN}
        >
          <Trash2 className="inline h-3 w-3" /> Remove all
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="ml-auto rounded-lg border border-brand px-2 py-1 text-[10px] font-bold text-brand"
        >
          Remove screenshot
        </button>
      </div>
      <canvas
        ref={canvasRef}
        className="max-h-[420px] w-full cursor-crosshair rounded-lg border border-beige bg-surface-muted touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          setDrag(null);
          setStrokePoints(null);
        }}
      />
      <label className="mt-2 block text-[10px] font-extrabold uppercase text-ink/50">
        Caption (optional)
        <input
          value={draft.caption}
          onChange={(e) => onChange({ ...draft, caption: e.target.value })}
          className="mt-1 w-full rounded-lg border border-beige bg-surface-muted px-2 py-1.5 text-xs"
        />
      </label>
      <p className="mt-1 text-[10px] text-ink/50">
        Blur permanently redacts pixels in the exported image before upload.
      </p>
    </div>
  );
}

function VideoEvidenceCard({
  draft,
  onChange,
  onRemove,
}: {
  draft: EvidenceDraft;
  onChange: (next: EvidenceDraft) => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-beige bg-surface-muted/40 p-3">
      <p className="text-[10px] font-extrabold uppercase text-ink/50">Video attachment</p>
      <video
        src={draft.previewUrl}
        controls
        playsInline
        preload="metadata"
        className="block max-h-[320px] w-full rounded-lg bg-ink/90"
      />
      <p className="text-xs font-semibold text-ink">{draft.fileName}</p>
      <label className="block text-[10px] font-extrabold uppercase text-ink/50">
        Caption (optional)
        <input
          value={draft.caption}
          onChange={(e) => onChange({ ...draft, caption: e.target.value })}
          className="mt-1 w-full rounded-lg border border-beige bg-surface-muted px-2 py-1.5 text-xs"
        />
      </label>
      <button
        type="button"
        onClick={onRemove}
        className="rounded-lg border border-brand px-2 py-1 text-[10px] font-bold text-brand"
      >
        Remove video
      </button>
    </div>
  );
}

export function BugEvidenceEditor({
  items,
  onChange,
}: {
  items: EvidenceDraft[];
  onChange: (next: EvidenceDraft[]) => void;
}) {
  const { currentUser } = useApp();
  const actor: SupportBugActorDto = {
    name: currentUser?.name,
    email: currentUser?.email,
    role: currentUser?.role,
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [attachmentError, setAttachmentError] = useState('');

  const addBlob = (blob: Blob, fileName: string, source: EvidenceDraft['source']) => {
    const sizeErr = validateEvidenceBlobForUpload(fileName, blob);
    if (sizeErr) {
      setAttachmentError(sizeErr);
      return;
    }
    setAttachmentError('');
    const previewUrl = URL.createObjectURL(blob);
    onChange([
      ...items,
      {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fileName,
        previewUrl,
        blob,
        caption: '',
        source,
        annotations: [],
      },
    ]);
  };

  const mimeForUploadFile = (file: File): string =>
    inferBugEvidenceContentType(file.name, file.type);

  const onFiles = (files: FileList | null) => {
    if (!files?.length) return;
    Array.from(files).forEach((file) => {
      const mime = mimeForUploadFile(file);
      if (!isBugEvidenceAllowedMime(mime)) {
        setAttachmentError(evidenceInvalidTypeMessage());
        return;
      }
      const blob =
        mime && file.type !== mime
          ? new Blob([file], { type: mime })
          : file;
      const sizeErr = validateEvidenceBlobForUpload(file.name, blob);
      if (sizeErr) {
        setAttachmentError(sizeErr);
        return;
      }
      addBlob(blob, file.name, 'upload');
    });
  };

  const importFromUrl = async (raw: string) => {
    const url = raw.trim();
    if (!url || !/^https?:\/\//i.test(url)) return;
    try {
      const blob = await blobFromImageUrl(url, actor);
      const name = url.split('/').pop()?.split('?')[0] || `image-${Date.now()}.png`;
      addBlob(blob, name, 'image_url');
      setImageUrlInput('');
    } catch {
      /* URL import unavailable — use Upload or paste image bytes */
    }
  };

  const captureScreen = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      window.alert('Screen capture is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0);
      stream.getTracks().forEach((t) => t.stop());
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
      if (blob) addBlob(blob, `screen-${Date.now()}.png`, 'screen_capture');
    } catch {
      /* user cancelled */
    }
  };

  const removeAll = () => {
    items.forEach((d) => {
      if (d.previewUrl.startsWith('blob:')) URL.revokeObjectURL(d.previewUrl);
    });
    onChange([]);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target;
      const inTextField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable);

      const itemsList = e.clipboardData?.items;
      if (itemsList) {
        const imageItem = Array.from(itemsList).find((i) => i.type.startsWith('image/'));
        if (imageItem) {
          const file = imageItem.getAsFile();
          if (file) {
            e.preventDefault();
            addBlob(file, `paste-${Date.now()}.png`, 'paste');
            return;
          }
        }
      }

      if (inTextField) return;

      const text = e.clipboardData?.getData('text/plain')?.trim();
      if (text && /^https?:\/\//i.test(text)) {
        e.preventDefault();
        void importFromUrl(text);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [items, onChange]);

  return (
    <div className="space-y-3">
      {attachmentError ? (
        <p
          className="rounded-lg border border-brand/25 bg-brand/5 px-3 py-2 text-xs font-semibold leading-relaxed text-brand"
          role="alert"
        >
          {attachmentError}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="inline-flex items-center gap-1 rounded-xl border border-beige px-3 py-2 text-xs font-bold text-ink"
        >
          <Upload className="h-3.5 w-3.5" /> Upload images / video
        </button>
        <button
          type="button"
          onClick={() => void captureScreen()}
          className="inline-flex items-center gap-1 rounded-xl border border-beige px-3 py-2 text-xs font-bold text-ink"
        >
          <Camera className="h-3.5 w-3.5" /> Capture screen
        </button>
        <span className="inline-flex items-center gap-1 rounded-xl border border-dashed border-beige px-3 py-2 text-xs font-semibold text-ink/60">
          <ClipboardPaste className="h-3.5 w-3.5" /> Paste image or URL (Ctrl+V)
        </span>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="url"
          value={imageUrlInput}
          onChange={(e) => setImageUrlInput(e.target.value)}
          placeholder="Paste image link (https://…)"
          className="flex-1 rounded-xl border border-beige bg-surface-muted px-3 py-2 text-xs"
        />
        <button
          type="button"
          onClick={() => void importFromUrl(imageUrlInput)}
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-beige px-3 py-2 text-xs font-bold text-ink"
        >
          <Link2 className="h-3.5 w-3.5" /> Add from link
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
        multiple
        className="hidden"
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {items.length > 1 && (
        <button
          type="button"
          onClick={removeAll}
          className="rounded-lg border border-brand px-3 py-1.5 text-[10px] font-bold uppercase text-brand"
        >
          Remove all ({items.length})
        </button>
      )}
      {items.length === 0 ? (
        <div className="flex min-h-[100px] items-center justify-center rounded-xl border border-dashed border-beige bg-surface-muted text-xs text-ink/50">
          Add screenshots or screen recordings (MP4, WebM, MOV up to 50 MB).
        </div>
      ) : (
        items.map((draft, index) => {
          const removeDraft = () => {
            const revokeIfBlob = (url: string) => {
              if (url.startsWith('blob:')) URL.revokeObjectURL(url);
            };
            revokeIfBlob(draft.previewUrl);
            onChange(items.filter((_, i) => i !== index));
          };
          const patchDraft = (next: EvidenceDraft) => {
            const copy = [...items];
            copy[index] = next;
            onChange(copy);
          };
          if (isBugEvidenceVideoMime(draft.blob.type)) {
            return (
              <VideoEvidenceCard
                key={draft.id}
                draft={draft}
                onChange={patchDraft}
                onRemove={removeDraft}
              />
            );
          }
          return (
            <SingleEvidenceEditor
              key={draft.id}
              draft={draft}
              onChange={patchDraft}
              onRemove={removeDraft}
            />
          );
        })
      )}
    </div>
  );
}

export type EvidenceUploadResult = { id: string; url: string };

export type EvidenceUploadProgress = {
  fileName: string;
  mediaKind: 'image' | 'video';
  /** Short label for submit button / status line */
  label: string;
  percent?: number;
};

export type UploadEvidenceDraftsOptions = {
  onProgress?: (progress: EvidenceUploadProgress) => void;
};

async function readEvidenceApiJson(res: Response): Promise<{
  id?: string;
  url?: string;
  uploadUrl?: string;
  uploadHeaders?: Record<string, string>;
  sessionId?: string;
  partSize?: number;
  totalParts?: number;
  message?: string;
  code?: string;
}> {
  const text = await res.text();
  if (!text.trim()) {
    return {};
  }
  try {
    return JSON.parse(text) as {
      id?: string;
      url?: string;
      uploadUrl?: string;
      uploadHeaders?: Record<string, string>;
      sessionId?: string;
      partSize?: number;
      totalParts?: number;
      message?: string;
      code?: string;
    };
  } catch {
    if (res.status === 404) {
      throw new Error(
        evidenceUploadApiError('server route missing', 404, {
          message: 'Upload API is not available on this deployment.',
        })
      );
    }
    throw new Error(
      res.status === 413
        ? evidenceUploadApiError('file too large for server', 413, {
            message: 'Try a smaller file (images up to 8 MB, videos up to 50 MB).',
          })
        : evidenceUploadApiError('unexpected response', res.status, {
            message: text.slice(0, 160) || 'Invalid server response.',
          })
    );
  }
}

async function uploadEvidenceDraftChunkedS3(
  actor: { name?: string; email?: string; role?: string },
  draft: EvidenceDraft,
  contentType: string,
  fileName: string,
  metadata: BugEvidenceUploadMetadataDto,
  onProgress?: (progress: EvidenceUploadProgress) => void
): Promise<EvidenceUploadResult> {
  const mediaKind = bugEvidenceMediaKind({ fileName, fileType: contentType });
  const reportProgress = (part: number, total: number) => {
    const percent = Math.min(99, Math.round((part / total) * 100));
    onProgress?.({
      fileName,
      mediaKind,
      label:
        mediaKind === 'video'
          ? `Uploading video… ${percent}%`
          : `Uploading file… ${percent}%`,
      percent,
    });
  };
  onProgress?.({
    fileName,
    mediaKind,
    label: mediaKind === 'video' ? 'Uploading video…' : 'Uploading attachment…',
  });
  const initRes = await fetch('/api/support/bugs/evidence/multipart/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      actor,
      contentType,
      fileName,
      fileSize: draft.blob.size,
      metadata,
    }),
  });
  const initData = await readEvidenceApiJson(initRes);
  const requiresChunked = shouldUseBugEvidencePresignedUpload(
    draft.blob.size,
    contentType,
    fileName
  );
  if (initData.code === 'S3_NOT_CONFIGURED') {
    if (requiresChunked) {
      throw new Error(
        evidenceUploadApiError('storage configuration', 503, {
          message: 'Video and large file storage is not configured on the server.',
        })
      );
    }
    return uploadEvidenceDraftMultipart(actor, draft, fileName, metadata, onProgress);
  }
  if (!initRes.ok || !initData.sessionId || !initData.id) {
    throw new Error(evidenceUploadApiError('start', initRes.status, initData));
  }

  const partSize = initData.partSize || BUG_EVIDENCE_MULTIPART_CHUNK_BYTES;
  const totalParts =
    initData.totalParts || Math.ceil(draft.blob.size / partSize);
  let partNumber = 1;
  reportProgress(0, totalParts);
  for (let offset = 0; offset < draft.blob.size; offset += partSize) {
    const slice = draft.blob.slice(offset, offset + partSize);
    const form = new FormData();
    form.append('actor', JSON.stringify(actor));
    form.append('sessionId', initData.sessionId);
    form.append('partNumber', String(partNumber));
    form.append('chunk', slice, `part-${partNumber}`);
    const partRes = await fetch('/api/support/bugs/evidence/multipart/part', {
      method: 'POST',
      body: form,
    });
    const partData = await readEvidenceApiJson(partRes);
    if (!partRes.ok) {
      throw new Error(
        evidenceUploadApiError(`part ${partNumber} of ${totalParts}`, partRes.status, partData)
      );
    }
    reportProgress(partNumber, totalParts);
    partNumber += 1;
  }

  onProgress?.({
    fileName,
    mediaKind,
    label: 'Finalizing upload…',
    percent: 99,
  });
  const completeRes = await fetch('/api/support/bugs/evidence/multipart/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actor, sessionId: initData.sessionId }),
  });
  const completeData = await readEvidenceApiJson(completeRes);
  if (!completeRes.ok || !completeData.id) {
    throw new Error(evidenceUploadApiError('finalize', completeRes.status, completeData));
  }
  onProgress?.({
    fileName,
    mediaKind,
    label: mediaKind === 'video' ? 'Video uploaded' : 'Upload complete',
    percent: 100,
  });
  return { id: completeData.id, url: completeData.url || initData.url || '' };
}

/** Presign API remains available; browser PUT needs S3 CORS. Prefer chunked upload in UI. */
async function uploadEvidenceDraftViaPresignedS3(
  actor: { name?: string; email?: string; role?: string },
  draft: EvidenceDraft,
  contentType: string,
  fileName: string,
  metadata: BugEvidenceUploadMetadataDto
): Promise<EvidenceUploadResult> {
  const presignRes = await fetch('/api/support/bugs/evidence/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      actor,
      contentType,
      fileName,
      fileSize: draft.blob.size,
      metadata,
    }),
  });
  let presignData: Awaited<ReturnType<typeof readEvidenceApiJson>>;
  try {
    presignData = await readEvidenceApiJson(presignRes);
  } catch (e) {
    if (presignRes.status === 404) {
      return uploadEvidenceDraftChunkedS3(actor, draft, contentType, fileName, metadata);
    }
    throw e;
  }
  const requiresDirect = shouldUseBugEvidencePresignedUpload(
    draft.blob.size,
    contentType,
    fileName
  );
  if (presignRes.status === 404) {
    return uploadEvidenceDraftChunkedS3(actor, draft, contentType, fileName, metadata);
  }
  if (presignData.code === 'S3_NOT_CONFIGURED') {
    if (requiresDirect) {
      throw new Error(
        'Direct upload requires S3 env vars on the server. Use chunked upload or configure AWS on Vercel.'
      );
    }
    return uploadEvidenceDraftMultipart(actor, draft, fileName, metadata);
  }
  if (!presignRes.ok || !presignData.uploadUrl || !presignData.id) {
    throw new Error(presignData.message || 'Could not start evidence upload.');
  }
  const putRes = await fetch(presignData.uploadUrl, {
    method: 'PUT',
    headers: { ...(presignData.uploadHeaders || { 'Content-Type': contentType }) },
    body: draft.blob,
  });
  if (!putRes.ok) {
    throw new Error(
      'Video upload to storage failed. If this persists, ask admin to allow PUT from this site on the S3 bucket (CORS).'
    );
  }
  return { id: presignData.id, url: presignData.url || '' };
}

async function uploadEvidenceDraftMultipart(
  actor: { name?: string; email?: string; role?: string },
  draft: EvidenceDraft,
  fileName: string,
  metadata: BugEvidenceUploadMetadataDto,
  onProgress?: (progress: EvidenceUploadProgress) => void
): Promise<EvidenceUploadResult> {
  const mediaKind = bugEvidenceMediaKind({ fileName, fileType: draft.blob.type });
  onProgress?.({
    fileName,
    mediaKind,
    label: mediaKind === 'video' ? 'Uploading video…' : 'Uploading image…',
  });
  const form = new FormData();
  form.append('actor', JSON.stringify(actor));
  form.append('file', draft.blob, fileName);
  form.append('metadata', JSON.stringify(metadata));
  const res = await fetch('/api/support/bugs/evidence', { method: 'POST', body: form });
  const data = await readEvidenceApiJson(res);
  if (!res.ok || !data.id) {
    throw new Error(evidenceUploadApiError('upload', res.status, data));
  }
  onProgress?.({
    fileName,
    mediaKind,
    label: mediaKind === 'video' ? 'Video uploaded' : 'Image uploaded',
    percent: 100,
  });
  return { id: data.id, url: data.url || '' };
}

export async function uploadEvidenceDrafts(
  actor: { name?: string; email?: string; role?: string },
  drafts: EvidenceDraft[],
  options?: UploadEvidenceDraftsOptions
): Promise<EvidenceUploadResult[]> {
  const onProgress = options?.onProgress;
  const uploaded: EvidenceUploadResult[] = [];
  for (const draft of drafts) {
    const fallbackName =
      bugEvidenceMediaKind({ fileName: draft.fileName, fileType: draft.blob.type }) === 'video'
        ? 'recording.mp4'
        : 'screenshot.png';
    const fileName = draft.fileName || fallbackName;
    const contentType = inferBugEvidenceContentType(fileName, draft.blob.type);
    const metadata: BugEvidenceUploadMetadataDto = {
      source: draft.source,
      caption: draft.caption || undefined,
      annotations: draft.annotations,
      annotationSpace: draft.annotationSpace,
    };
    const sizeErr = validateEvidenceBlobForUpload(fileName, draft.blob);
    if (sizeErr) {
      throw new Error(sizeErr);
    }

    if (shouldUseBugEvidencePresignedUpload(draft.blob.size, contentType, fileName)) {
      uploaded.push(
        await uploadEvidenceDraftChunkedS3(
          actor,
          draft,
          contentType,
          fileName,
          metadata,
          onProgress
        )
      );
    } else {
      uploaded.push(
        await uploadEvidenceDraftMultipart(actor, draft, fileName, metadata, onProgress)
      );
    }
  }
  return uploaded;
}