'use client';

import React, { useCallback, useEffect, useRef } from 'react';
import type { BugEvidence } from '../../types/bugs';
import { paintAnnotationsOnCanvas } from '../../lib/bugEvidenceDraw';

export function defaultAnnotationSpace(item: BugEvidence): { width: number; height: number } {
  const w = item.annotationSpace?.width ?? 720;
  const h = item.annotationSpace?.height ?? 405;
  return { width: w, height: h };
}

export function EvidenceAnnotationOverlay({
  annotations,
  space,
  className = '',
}: {
  annotations: BugEvidence['annotations'];
  space: { width: number; height: number };
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !annotations?.length) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    if (w < 1 || h < 1) return;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    const scale = Math.min(w / space.width, h / space.height);
    paintAnnotationsOnCanvas(ctx, annotations, scale);
  }, [annotations, space.height, space.width]);

  useEffect(() => {
    paint();
    const ro = new ResizeObserver(() => paint());
    const parent = canvasRef.current?.parentElement;
    if (parent) ro.observe(parent);
    return () => ro.disconnect();
  }, [paint]);

  if (!annotations?.length) return null;

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
      aria-hidden
    />
  );
}