import { MAX_IMAGE_BYTES } from '@/features/image-library/limits';
import { ImageLibraryError as HttpError } from '@/features/image-library/server/http';
import { imageSize } from 'image-size';

export { MAX_IMAGE_BYTES } from '@/features/image-library/limits';

export const IMAGE_PREFIX = 'website-images/';
const PUBLIC_IMAGE_PREFIX = '/m/';
const FORMATS: Record<string, { type: string; extension: string }> = {
  jpg: { type: 'image/jpeg', extension: 'jpg' },
  png: { type: 'image/png', extension: 'png' },
  webp: { type: 'image/webp', extension: 'webp' },
  gif: { type: 'image/gif', extension: 'gif' },
  avif: { type: 'image/avif', extension: 'avif' },
};

export function inspectImage(bytes: Uint8Array): {
  type: string;
  extension: string;
  width: number;
  height: number;
} {
  if (!bytes.length) throw new HttpError(400, 'Choose a non-empty image.');
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Images must be 10 MiB or smaller.');
  try {
    const dimensions = imageSize(bytes);
    const format = FORMATS[dimensions.type || ''];
    if (
      !format ||
      !dimensions.width ||
      !dimensions.height ||
      dimensions.width > 20000 ||
      dimensions.height > 20000 ||
      dimensions.width * dimensions.height > 80_000_000
    ) {
      throw new Error('Unsupported image');
    }
    return { ...format, width: dimensions.width, height: dimensions.height };
  } catch {
    throw new HttpError(
      415,
      'Use a valid JPEG, PNG, WebP, AVIF, or GIF image, up to 20,000 pixels per side and 80 megapixels.',
    );
  }
}

export function cleanFilename(value: string | null): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value || 'image');
  } catch {
    throw new HttpError(400, 'Invalid filename.');
  }
  // Control characters must never be persisted in user-provided object metadata.
  const name = decoded
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/\x00-\x1f\x7f]/g, '-')
    .normalize('NFC')
    .trim();
  if (!name || name.length > 180)
    throw new HttpError(400, 'Use a filename between 1 and 180 characters.');
  return name;
}

export function imageKey(name: string, extension: string, now = Date.now()): string {
  // R2 sorts keys ascending. Inverted timestamps give stable newest-first pagination.
  const time = String(9_999_999_999_999 - now).padStart(13, '0');
  const slug =
    name
      .replace(/\.[^.]+$/, '')
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 70) || 'image';
  return `${IMAGE_PREFIX}${time}-${crypto.randomUUID()}/${slug}.${extension}`;
}

export function validImageKey(key: string): boolean {
  return /^website-images\/\d{13}-[a-f0-9-]{36}\/[a-zA-Z0-9-]+\.(jpg|png|webp|gif|avif)$/.test(key);
}

// Public URLs are independent of the internal bucket layout.
export function publicImagePath(key: string): string {
  if (!validImageKey(key)) throw new HttpError(404, 'Image not found.');
  return PUBLIC_IMAGE_PREFIX + key.slice(IMAGE_PREFIX.length);
}

export function keyFromPublicPath(path: string): string | null {
  if (!path.startsWith(PUBLIC_IMAGE_PREFIX)) return null;
  const key = IMAGE_PREFIX + path.slice(PUBLIC_IMAGE_PREFIX.length);
  return validImageKey(key) ? key : null;
}
