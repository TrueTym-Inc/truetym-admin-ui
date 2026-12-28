import type { ImageItem } from '@/features/image-library/contracts';

// Immutable image metadata only: never image bytes, credentials or API responses.
// Listing still reads R2 on every request so new/deleted keys remain visible.
class ImageMetadataCache {
  private entries = new Map<string, { revision: string; expires: number; image: ImageItem }>();

  get(key: string, revision: string, now = Date.now()): ImageItem | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= now || entry.revision !== revision) return undefined;
    this.entries.set(key, entry);
    return entry.image;
  }

  set(key: string, revision: string, image: ImageItem, now = Date.now()) {
    this.entries.delete(key);
    if (this.entries.size >= 1000) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key, { revision, expires: now + 60_000, image });
  }

  clear() {
    this.entries.clear();
  }
}

export const imageMetadataCache = new ImageMetadataCache();
