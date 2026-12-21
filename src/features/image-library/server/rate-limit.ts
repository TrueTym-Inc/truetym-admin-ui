import { ImageLibraryError } from '@/features/image-library/server/http';

// Per-instance safeguard. Use an ingress/shared limiter when running multiple replicas.
const windows = new Map<string, { count: number; until: number }>();
export function limitImageRequests(identity: string, write: boolean, now = Date.now()): void {
  const key = `${write ? 'upload' : 'list'}:${identity}`;
  for (const [id, window] of windows) if (window.until <= now) windows.delete(id);
  const current = windows.get(key);
  if (current && current.count >= (write ? 30 : 60)) {
    throw new ImageLibraryError(429, 'Too many requests. Try again in a minute.');
  }
  if (!current && windows.size >= 10_000) {
    throw new ImageLibraryError(429, 'The image library is busy. Try again in a minute.');
  }
  windows.set(
    key,
    current ? { ...current, count: current.count + 1 } : { count: 1, until: now + 60_000 },
  );
}
