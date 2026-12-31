import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { BugEvidenceDto, BugEvidenceUploadMetadataDto } from '../types/supportBugApi';
import {
  BUG_EVIDENCE_MULTIPART_CHUNK_BYTES,
  S3_MULTIPART_MIN_PART_BYTES,
  bugEvidenceMaxBytesForMime,
  isBugEvidenceAllowedMime,
} from './bugEvidenceLimits';

/** @deprecated use bugEvidenceLimits */
export const BUG_EVIDENCE_MAX_BYTES = 8 * 1024 * 1024;

function dataRoot(): string {
  // Vercel/serverless: only /tmp is writable (project dir is read-only).
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join('/tmp', 'support-bugs');
  }
  return path.join(process.cwd(), '.data', 'support-bugs');
}

function pendingDir(): string {
  return path.join(dataRoot(), 'pending');
}

function bucketName(): string {
  return process.env.S3_BUCKET_NAME || 'hubinterior-quote-2026';
}

function bugEvidencePrefix(): string {
  const raw = process.env.S3_SUPPORT_BUG_PREFIX || 'bug-report/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export function isSupportBugS3Configured(): boolean {
  return Boolean(
    process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY && bucketName()
  );
}

function awsCredentials() {
  return {
    accessKeyId: (process.env.AWS_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.AWS_SECRET_ACCESS_KEY || '').trim(),
  };
}

function s3Client(): S3Client {
  return new S3Client({
    region: (process.env.AWS_REGION || 'ap-south-2').trim(),
    credentials: awsCredentials(),
  });
}

function presignS3Client(): S3Client {
  return new S3Client({
    region: (process.env.AWS_REGION || 'ap-south-2').trim(),
    credentials: awsCredentials(),
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

function pendingMetaS3Key(id: string): string {
  return `${bugEvidencePrefix()}pending/${id}.json`;
}

function multipartSessionS3Key(id: string): string {
  return `${bugEvidencePrefix()}pending/multipart/${id}.json`;
}

type MultipartUploadSession = {
  id: string;
  key: string;
  s3UploadId: string;
  contentType: string;
  fileName: string;
  fileSize: number;
  /** Number of client chunks (3 MB each) the uploader will send. */
  totalParts: number;
  receivedClientParts: number[];
  pendingBufferB64: string;
  nextS3PartNumber: number;
  meta: BugEvidenceUploadMetadataDto;
  /** Completed S3 multipart parts (≥ 5 MB each, except possibly the final). */
  parts: { partNumber: number; etag: string }[];
  url: string;
  createdAt: string;
};

async function readMultipartSession(id: string): Promise<MultipartUploadSession | null> {
  if (!isSupportBugS3Configured()) return null;
  try {
    const res = await s3Client().send(
      new GetObjectCommand({ Bucket: bucketName(), Key: multipartSessionS3Key(id) })
    );
    const raw = await res.Body?.transformToString();
    if (!raw) return null;
    return JSON.parse(raw) as MultipartUploadSession;
  } catch {
    return null;
  }
}

async function writeMultipartSession(session: MultipartUploadSession): Promise<void> {
  await s3Client().send(
    new PutObjectCommand({
      Bucket: bucketName(),
      Key: multipartSessionS3Key(session.id),
      Body: JSON.stringify(session),
      ContentType: 'application/json',
    })
  );
}

function publicUrlForS3Key(key: string): string {
  const base = String(process.env.S3_PUBLIC_BASE_URL || '').trim().replace(/\/$/, '');
  if (base) return `${base}/${key.replace(/^\//, '')}`;
  const bucket = bucketName();
  const region = process.env.AWS_REGION || 'ap-south-2';
  return `https://${bucket}.s3.${region}.amazonaws.com/${key.replace(/^\//, '')}`;
}

function extForContentType(contentType: string): string {
  if (contentType === 'image/png') return 'png';
  if (contentType === 'image/webp') return 'webp';
  if (contentType === 'video/mp4') return 'mp4';
  if (contentType === 'video/webm') return 'webm';
  if (contentType === 'video/quicktime') return 'mov';
  return 'jpg';
}

async function ensureDirs() {
  await mkdir(pendingDir(), { recursive: true });
}

type PendingMeta = {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  source: BugEvidenceUploadMetadataDto['source'];
  caption?: string;
  annotations: BugEvidenceUploadMetadataDto['annotations'];
  annotationSpace?: BugEvidenceUploadMetadataDto['annotationSpace'];
  localFile: string;
  url: string;
  createdAt: string;
};

async function writePendingMeta(record: PendingMeta): Promise<void> {
  await ensureDirs();
  await writeFile(path.join(pendingDir(), `${record.id}.json`), JSON.stringify(record));
  if (isSupportBugS3Configured()) {
    await s3Client().send(
      new PutObjectCommand({
        Bucket: bucketName(),
        Key: pendingMetaS3Key(record.id),
        Body: JSON.stringify(record),
        ContentType: 'application/json',
      })
    );
  }
}

async function readPendingMeta(id: string): Promise<PendingMeta | null> {
  try {
    const raw = await readFile(path.join(pendingDir(), `${id}.json`), 'utf8');
    return JSON.parse(raw) as PendingMeta;
  } catch {
    // fall through — e.g. another serverless instance handled the upload
  }
  if (!isSupportBugS3Configured()) return null;
  try {
    const res = await s3Client().send(
      new GetObjectCommand({ Bucket: bucketName(), Key: pendingMetaS3Key(id) })
    );
    const raw = await res.Body?.transformToString();
    if (!raw) return null;
    return JSON.parse(raw) as PendingMeta;
  } catch {
    return null;
  }
}

/** Browser → S3 PUT (avoids Vercel ~4.5 MB function body limit). Video limit remains 50 MB. */
export async function createPresignedBugEvidenceUpload(
  contentType: string,
  fileName: string,
  fileSize: number,
  meta: BugEvidenceUploadMetadataDto
): Promise<{ id: string; url: string; uploadUrl: string; uploadHeaders: Record<string, string> }> {
  if (!isSupportBugS3Configured()) {
    throw new Error('S3_NOT_CONFIGURED');
  }
  if (!isBugEvidenceAllowedMime(contentType)) {
    throw new Error('INVALID_TYPE');
  }
  const maxBytes = bugEvidenceMaxBytesForMime(contentType);
  if (fileSize > maxBytes) {
    throw new Error('FILE_TOO_LARGE');
  }

  const id = `ev-${randomUUID()}`;
  const ext = extForContentType(contentType);
  const defaultStem = contentType.startsWith('video/') ? 'recording' : 'screenshot';
  const safeName = (fileName || `${defaultStem}.${ext}`).replace(/[^\w.\-]+/g, '_');
  const key = `${bugEvidencePrefix()}${id}.${ext}`;

  const uploadHeaders: Record<string, string> = { 'Content-Type': contentType };
  const uploadUrl = await getSignedUrl(
    presignS3Client(),
    new PutObjectCommand({
      Bucket: bucketName(),
      Key: key,
      ContentType: contentType,
    }),
    { expiresIn: 900 }
  );

  const url = publicUrlForS3Key(key);
  const record: PendingMeta = {
    id,
    fileName: safeName,
    fileType: contentType,
    fileSize,
    source: meta.source,
    caption: meta.caption,
    annotations: meta.annotations || [],
    annotationSpace: meta.annotationSpace,
    localFile: '',
    url,
    createdAt: new Date().toISOString(),
  };
  await writePendingMeta(record);
  return { id, url, uploadUrl, uploadHeaders };
}

export async function beginMultipartBugEvidenceUpload(
  contentType: string,
  fileName: string,
  fileSize: number,
  meta: BugEvidenceUploadMetadataDto
): Promise<{
  sessionId: string;
  id: string;
  url: string;
  partSize: number;
  totalParts: number;
}> {
  if (!isSupportBugS3Configured()) {
    throw new Error('S3_NOT_CONFIGURED');
  }
  if (!isBugEvidenceAllowedMime(contentType)) {
    throw new Error('INVALID_TYPE');
  }
  const maxBytes = bugEvidenceMaxBytesForMime(contentType);
  if (fileSize > maxBytes) {
    throw new Error('FILE_TOO_LARGE');
  }
  if (fileSize <= 0) {
    throw new Error('INVALID_SIZE');
  }

  const id = `ev-${randomUUID()}`;
  const ext = extForContentType(contentType);
  const defaultStem = contentType.startsWith('video/') ? 'recording' : 'screenshot';
  const safeName = (fileName || `${defaultStem}.${ext}`).replace(/[^\w.\-]+/g, '_');
  const key = `${bugEvidencePrefix()}${id}.${ext}`;
  const partSize = BUG_EVIDENCE_MULTIPART_CHUNK_BYTES;
  const totalParts = Math.ceil(fileSize / partSize);

  const created = await s3Client().send(
    new CreateMultipartUploadCommand({
      Bucket: bucketName(),
      Key: key,
      ContentType: contentType,
    })
  );
  const s3UploadId = created.UploadId;
  if (!s3UploadId) {
    throw new Error('MULTIPART_START_FAILED');
  }

  const url = publicUrlForS3Key(key);
  const session: MultipartUploadSession = {
    id,
    key,
    s3UploadId,
    contentType,
    fileName: safeName,
    fileSize,
    totalParts,
    receivedClientParts: [],
    pendingBufferB64: '',
    nextS3PartNumber: 1,
    meta: {
      source: meta.source,
      caption: meta.caption,
      annotations: meta.annotations || [],
      annotationSpace: meta.annotationSpace,
    },
    parts: [],
    url,
    createdAt: new Date().toISOString(),
  };
  await writeMultipartSession(session);

  return { sessionId: id, id, url, partSize, totalParts };
}

async function appendS3MultipartPart(session: MultipartUploadSession, body: Buffer): Promise<void> {
  if (body.length === 0) return;
  const uploaded = await s3Client().send(
    new UploadPartCommand({
      Bucket: bucketName(),
      Key: session.key,
      UploadId: session.s3UploadId,
      PartNumber: session.nextS3PartNumber,
      Body: body,
    })
  );
  const etag = uploaded.ETag;
  if (!etag) {
    throw new Error('PART_UPLOAD_FAILED');
  }
  session.parts.push({ partNumber: session.nextS3PartNumber, etag });
  session.nextS3PartNumber += 1;
}

export async function uploadMultipartBugEvidencePart(
  sessionId: string,
  partNumber: number,
  chunk: Buffer
): Promise<void> {
  const session = await readMultipartSession(sessionId);
  if (!session) {
    throw new Error('SESSION_NOT_FOUND');
  }
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > session.totalParts) {
    throw new Error('INVALID_PART');
  }
  if (chunk.length === 0) {
    throw new Error('EMPTY_PART');
  }
  if (chunk.length > BUG_EVIDENCE_MULTIPART_CHUNK_BYTES + 256 * 1024) {
    throw new Error('PART_TOO_LARGE');
  }
  if (!session.receivedClientParts) {
    session.receivedClientParts = [];
  }
  if (session.receivedClientParts.includes(partNumber)) {
    return;
  }

  let pending = Buffer.concat([
    session.pendingBufferB64 ? Buffer.from(session.pendingBufferB64, 'base64') : Buffer.alloc(0),
    chunk,
  ]);

  while (pending.length >= S3_MULTIPART_MIN_PART_BYTES) {
    const slice = pending.subarray(0, S3_MULTIPART_MIN_PART_BYTES);
    pending = pending.subarray(S3_MULTIPART_MIN_PART_BYTES);
    await appendS3MultipartPart(session, slice);
  }

  session.pendingBufferB64 = pending.length > 0 ? pending.toString('base64') : '';
  session.receivedClientParts.push(partNumber);
  session.receivedClientParts.sort((a, b) => a - b);
  await writeMultipartSession(session);
}

export async function completeMultipartBugEvidenceUpload(
  sessionId: string
): Promise<{ id: string; url: string }> {
  const session = await readMultipartSession(sessionId);
  if (!session) {
    throw new Error('SESSION_NOT_FOUND');
  }
  const received = session.receivedClientParts || [];
  if (received.length !== session.totalParts) {
    throw new Error('INCOMPLETE_UPLOAD');
  }

  const tail = session.pendingBufferB64
    ? Buffer.from(session.pendingBufferB64, 'base64')
    : Buffer.alloc(0);
  if (tail.length > 0) {
    await appendS3MultipartPart(session, tail);
    session.pendingBufferB64 = '';
    await writeMultipartSession(session);
  }

  if (session.parts.length === 0) {
    throw new Error('INCOMPLETE_UPLOAD');
  }

  await s3Client().send(
    new CompleteMultipartUploadCommand({
      Bucket: bucketName(),
      Key: session.key,
      UploadId: session.s3UploadId,
      MultipartUpload: {
        Parts: session.parts.map((p) => ({
          PartNumber: p.partNumber,
          ETag: p.etag,
        })),
      },
    })
  );

  const record: PendingMeta = {
    id: session.id,
    fileName: session.fileName,
    fileType: session.contentType,
    fileSize: session.fileSize,
    source: session.meta.source,
    caption: session.meta.caption,
    annotations: session.meta.annotations || [],
    annotationSpace: session.meta.annotationSpace,
    localFile: '',
    url: session.url,
    createdAt: session.createdAt,
  };
  await writePendingMeta(record);

  return { id: session.id, url: session.url };
}

export async function uploadBugEvidenceFile(
  buffer: Buffer,
  contentType: string,
  fileName: string,
  meta: BugEvidenceUploadMetadataDto
): Promise<{ id: string; url: string }> {
  if (!isBugEvidenceAllowedMime(contentType)) {
    throw new Error('INVALID_TYPE');
  }
  const maxBytes = bugEvidenceMaxBytesForMime(contentType);
  if (buffer.length > maxBytes) {
    throw new Error('FILE_TOO_LARGE');
  }

  const id = `ev-${randomUUID()}`;
  const ext = extForContentType(contentType);
  const defaultStem = contentType.startsWith('video/') ? 'recording' : 'screenshot';
  const safeName = (fileName || `${defaultStem}.${ext}`).replace(/[^\w.\-]+/g, '_');

  if (isSupportBugS3Configured()) {
    const key = `${bugEvidencePrefix()}${id}.${ext}`;
    await s3Client().send(
      new PutObjectCommand({
        Bucket: bucketName(),
        Key: key,
        Body: buffer,
        ContentType: contentType,
      })
    );
    const url = publicUrlForS3Key(key);
    const record: PendingMeta = {
      id,
      fileName: safeName,
      fileType: contentType,
      fileSize: buffer.length,
      source: meta.source,
      caption: meta.caption,
      annotations: meta.annotations || [],
      annotationSpace: meta.annotationSpace,
      localFile: '',
      url,
      createdAt: new Date().toISOString(),
    };
    await writePendingMeta(record);
    return { id, url };
  }

  await ensureDirs();
  const localFile = path.join(pendingDir(), `${id}.${ext}`);
  await writeFile(localFile, buffer);
  const url = `/api/support/bugs/evidence/${encodeURIComponent(id)}/file`;
  const record: PendingMeta = {
    id,
    fileName: safeName,
    fileType: contentType,
    fileSize: buffer.length,
    source: meta.source,
    caption: meta.caption,
    annotations: meta.annotations || [],
    annotationSpace: meta.annotationSpace,
    localFile,
    url,
    createdAt: new Date().toISOString(),
  };
  await writePendingMeta(record);
  return { id, url };
}

export async function readPendingEvidenceFile(id: string): Promise<{
  buffer: Buffer;
  contentType: string;
} | null> {
  const meta = await readPendingMeta(id);
  if (!meta?.localFile) return null;
  try {
    const buffer = await readFile(meta.localFile);
    return { buffer, contentType: meta.fileType };
  } catch {
    return null;
  }
}

export async function resolveAttachmentIds(ids: string[]): Promise<BugEvidenceDto[]> {
  const unique = [...new Set(ids.map((x) => x.trim()).filter(Boolean))];
  const out: BugEvidenceDto[] = [];
  for (const id of unique) {
    const meta = await readPendingMeta(id);
    if (!meta) continue;
    out.push({
      id: meta.id,
      fileName: meta.fileName,
      fileType: meta.fileType,
      fileSize: meta.fileSize,
      source: meta.source,
      caption: meta.caption,
      annotations: meta.annotations || [],
      annotationSpace: meta.annotationSpace,
      url: meta.url,
      createdAt: meta.createdAt,
    });
  }
  return out;
}