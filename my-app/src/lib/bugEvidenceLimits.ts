export const BUG_EVIDENCE_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const BUG_EVIDENCE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

/** Bodies larger than this cannot pass through Vercel serverless — use chunked API upload. */
export const BUG_EVIDENCE_SERVERLESS_BODY_BYTES = 4 * 1024 * 1024;

/** Client → API chunk size (must stay under Vercel ~4.5 MB request limit). */
export const BUG_EVIDENCE_MULTIPART_CHUNK_BYTES = 3 * 1024 * 1024;

/** AWS S3: every part except the last must be at least 5 MB (we coalesce on the server). */
export const S3_MULTIPART_MIN_PART_BYTES = 5 * 1024 * 1024;

export function inferBugEvidenceContentType(fileName: string, blobType?: string): string {
  const type = (blobType || '').trim();
  if (type && isBugEvidenceAllowedMime(type)) return type;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return type || 'image/png';
}

export function shouldUseBugEvidencePresignedUpload(
  fileSize: number,
  mime: string,
  fileName?: string
): boolean {
  if (isBugEvidenceVideoMime(mime) || mime.startsWith('video/')) return true;
  if (fileName && bugEvidenceMediaKind({ fileName, fileType: mime }) === 'video') {
    return true;
  }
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