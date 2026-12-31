export const BUG_EVIDENCE_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const BUG_EVIDENCE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

/** Bodies larger than this cannot pass through Vercel serverless — use S3 presigned PUT instead. */
export const BUG_EVIDENCE_SERVERLESS_BODY_BYTES = 4 * 1024 * 1024;

export function shouldUseBugEvidencePresignedUpload(fileSize: number, mime: string): boolean {
  if (isBugEvidenceVideoMime(mime)) return true;
  return fileSize > BUG_EVIDENCE_SERVERLESS_BODY_BYTES;
}

export const BUG_EVIDENCE_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const BUG_EVIDENCE_VIDEO_MIME = ['video/mp4', 'video/webm', 'video/quicktime'] as const;

export function isBugEvidenceVideoMime(mime: string): boolean {
  return (BUG_EVIDENCE_VIDEO_MIME as readonly string[]).includes(mime);
}

export function isBugEvidenceImageMime(mime: string): boolean {
  return (BUG_EVIDENCE_IMAGE_MIME as readonly string[]).includes(mime);
}

export function isBugEvidenceAllowedMime(mime: string): boolean {
  return isBugEvidenceImageMime(mime) || isBugEvidenceVideoMime(mime);
}

export function bugEvidenceMaxBytesForMime(mime: string): number {
  return isBugEvidenceVideoMime(mime)
    ? BUG_EVIDENCE_VIDEO_MAX_BYTES
    : BUG_EVIDENCE_IMAGE_MAX_BYTES;
}

export function bugEvidenceMediaKind(item: {
  fileName?: string;
  fileType?: string;
}): 'image' | 'video' {
  const mime = (item.fileType || '').toLowerCase();
  if (mime.startsWith('video/')) return 'video';
  if (/\.(mp4|webm|mov|m4v)$/i.test(item.fileName || '')) return 'video';
  return 'image';
}