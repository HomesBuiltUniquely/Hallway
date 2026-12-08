import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'crypto';

export const CAMPAIGN_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function campaignPrefix(): string {
  const raw = process.env.S3_CAMPAIGN_PREFIX || 'camping/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

function bucketName(): string {
  return process.env.S3_BUCKET_NAME || 'hubinterior-quote-2026';
}

function awsRegion(): string {
  return process.env.AWS_REGION || 'ap-south-2';
}

export function isS3CampaignConfigured(): boolean {
  return Boolean(
    process.env.AWS_ACCESS_KEY_ID &&
      process.env.AWS_SECRET_ACCESS_KEY &&
      bucketName()
  );
}

function s3Client(): S3Client {
  return new S3Client({
    region: awsRegion(),
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    },
  });
}

export function buildCampaignObjectKey(campaignId: string, ext: string): string {
  const safeId = String(campaignId).replace(/[^a-zA-Z0-9_-]/g, '');
  const safeExt = ext.replace(/^\./, '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  return `${campaignPrefix()}${safeId}/${randomUUID()}.${safeExt}`;
}

export function publicUrlForS3Key(key: string): string {
  const base = String(process.env.S3_PUBLIC_BASE_URL || '').trim().replace(/\/$/, '');
  if (base) return `${base}/${key.replace(/^\//, '')}`;
  const bucket = bucketName();
  const region = awsRegion();
  return `https://${bucket}.s3.${region}.amazonaws.com/${key.replace(/^\//, '')}`;
}

/** Parse object key from stored HTTPS URL for this bucket/prefix. */
export function s3KeyFromCampaignImageUrl(imageUrl: string): string | null {
  const url = String(imageUrl || '').trim();
  if (!url) return null;
  try {
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname.replace(/^\//, ''));
    if (!path || path.includes('..')) return null;
    const prefix = campaignPrefix();
    const bucket = bucketName();
    if (!path.startsWith(prefix)) return null;
    if (u.hostname.startsWith(`${bucket}.s3.`)) return path;
    const publicBase = String(process.env.S3_PUBLIC_BASE_URL || '').trim();
    if (publicBase) {
      try {
        const baseHost = new URL(publicBase).hostname;
        if (u.hostname === baseHost) return path;
      } catch {
        /* ignore */
      }
    }
    return null;
  } catch {
    return null;
  }
}

function extForContentType(contentType: string): string {
  switch (contentType) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'jpg';
  }
}

function detectImageType(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function validateCampaignImageBuffer(
  buffer: Buffer,
  declaredContentType?: string
): { contentType: string; ext: string } {
  if (buffer.length > CAMPAIGN_IMAGE_MAX_BYTES) {
    throw new Error('Image is larger than 5 MB');
  }
  const detected = detectImageType(buffer);
  if (!detected || !ALLOWED_TYPES.has(detected)) {
    throw new Error('Only PNG, JPG, or WebP images are allowed');
  }
  const declared = String(declaredContentType || '').split(';')[0].trim().toLowerCase();
  if (declared && declared !== detected && !ALLOWED_TYPES.has(declared)) {
    throw new Error('Invalid image type');
  }
  const contentType = detected;
  return { contentType, ext: extForContentType(contentType) };
}

export async function uploadCampaignImage(
  buffer: Buffer,
  campaignId: string,
  declaredContentType?: string
): Promise<{ imageUrl: string; s3Key: string }> {
  if (!isS3CampaignConfigured()) {
    throw new Error('S3 campaign upload is not configured');
  }
  const { contentType, ext } = validateCampaignImageBuffer(buffer, declaredContentType);
  const key = buildCampaignObjectKey(campaignId, ext);
  await s3Client().send(
    new PutObjectCommand({
      Bucket: bucketName(),
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );
  return { imageUrl: publicUrlForS3Key(key), s3Key: key };
}

export async function deleteCampaignImage(imageUrl: string): Promise<void> {
  if (!isS3CampaignConfigured()) return;
  const key = s3KeyFromCampaignImageUrl(imageUrl);
  if (!key) return;
  try {
    await s3Client().send(
      new DeleteObjectCommand({
        Bucket: bucketName(),
        Key: key,
      })
    );
  } catch (err) {
    console.warn('[s3CampaignImages] delete failed:', err);
  }
}