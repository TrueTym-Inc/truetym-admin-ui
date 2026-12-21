import type { ImageItem, ImagePage } from '@/features/image-library/contracts';

export class ImageApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function fetchImages(
  token: string,
  query: string,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<ImagePage> {
  const params = new URLSearchParams({ q: query });
  if (cursor) params.set('cursor', cursor);
  const response = await fetch(`/api/image-library?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal,
  });
  const data = await response.json();
  if (!response.ok)
    throw new ImageApiError(response.status, data.error || 'Unable to load images.');
  return data;
}

export function uploadImage(
  file: File,
  token: string,
  progress: (value: number) => void,
  signal: AbortSignal,
): Promise<ImageItem> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    xhr.open('POST', '/api/image-library');
    xhr.timeout = 45_000;
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) progress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300)
          reject(new ImageApiError(xhr.status, data.error || 'Upload failed.'));
        else resolve(data.image);
      } catch {
        reject(new Error('Unexpected upload response. Refresh the library before retrying.'));
      }
    };
    xhr.onerror = () => reject(new Error('Connection lost. Check the library before retrying.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Check the library before retrying.'));
    xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
    xhr.onloadend = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    xhr.send(file);
  });
}
