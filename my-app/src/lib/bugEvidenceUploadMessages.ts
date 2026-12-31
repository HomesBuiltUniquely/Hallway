import {
  bugEvidenceMaxBytesForMime,
  bugEvidenceMediaKind,
  inferBugEvidenceContentType,
  isBugEvidenceAllowedMime,
} from './bugEvidenceLimits';

export function formatEvidenceFileSizeMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

export function evidenceFileTooLargeMessage(fileName: string, blobType: string, sizeBytes: number): string {
  const contentType = inferBugEvidenceContentType(fileName, blobType);
  const kind = bugEvidenceMediaKind({ fileName, fileType: contentType });
  const actual = formatEvidenceFileSizeMb(sizeBytes);
  if (kind === 'video') {
    return `This video is ${actual}, which exceeds the 50 MB limit. Compress or trim the recording and try again.`;
  }
  return `This image is ${actual}, which exceeds the 8 MB limit. Use a smaller screenshot or export at lower quality.`;
}

export function evidenceInvalidTypeMessage(): string {
  return 'Only JPEG, PNG, and WebP images and MP4, WebM, or MOV videos are allowed.';
}

export function validateEvidenceBlobForUpload(fileName: string, blob: Blob): string | null {
  const contentType = inferBugEvidenceContentType(fileName, blob.type);
  if (!isBugEvidenceAllowedMime(contentType)) {
    return evidenceInvalidTypeMessage();
  }
  const max = bugEvidenceMaxBytesForMime(contentType);
  if (blob.size > max) {
    return evidenceFileTooLargeMessage(fileName, blob.type, blob.size);
  }
  return null;
}

export function evidenceUploadApiError(
  step: string,
  status: number,
  data?: { message?: string; code?: string }
): string {
  const detail = data?.message?.trim() || data?.code?.trim() || `HTTP ${status}`;
  return `Evidence upload failed — ${step}: ${detail}`;
}