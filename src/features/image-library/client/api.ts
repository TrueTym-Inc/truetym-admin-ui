import type { ImageItem, ImagePage } from '@/features/image-library/contracts';

export class ImageApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly outcomeUncertain = false,
  ) {
    super(message);
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isImage(value: unknown): value is ImageItem {
  return (
    isRecord(value) &&
    ['key', 'name', 'url', 'type', 'uploadedAt', 'uploadedBy'].every(
      (key) => typeof value[key] === 'string',
    ) &&
    typeof value.size === 'number' &&
    Number.isFinite(value.size) &&
    value.size >= 0
  );
}

function responseError(status: number, data: unknown, upload: boolean): ImageApiError {
  const fallback: Record<number, string> = {
    401: 'Your session has expired. Please sign in again.',
    403: 'You do not have permission to perform this action.',
    413: 'The server rejected this file as too large. The library supports 10 MiB per image; ask an administrator to check the server upload limit.',
    429: 'Too many requests. Wait a minute before trying again.',
  };
  const detail = isRecord(data) && typeof data.error === 'string' ? data.error : undefined;
  const uncertain = upload && (status === 0 || status >= 500);
  const message = detail || fallback[status] || `The request failed (HTTP ${status}).`;
  return new ImageApiError(
    status,
    uncertain
      ? `${message} Check the library before retrying; the image may have been saved.`
      : message,
    uncertain,
  );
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
  const data = parseJson(await response.text());
  if (!response.ok) throw responseError(response.status, data, false);
  if (
    !isRecord(data) ||
    !Array.isArray(data.images) ||
    !data.images.every(isImage) ||
    !(data.cursor === null || typeof data.cursor === 'string') ||
    typeof data.searched !== 'boolean'
  ) {
    throw new ImageApiError(
      response.status,
      'The server returned an invalid image list. Refresh the library.',
    );
  }
  return data as unknown as ImagePage;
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
      const data = parseJson(xhr.responseText);
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(responseError(xhr.status, data, true));
      } else if (!isRecord(data) || !isImage(data.image)) {
        reject(
          new ImageApiError(
            xhr.status,
            'The server did not confirm the upload. Check the library before retrying; the image may have been saved.',
            true,
          ),
        );
      } else {
        resolve(data.image);
      }
    };
    xhr.onerror = () =>
      reject(
        new ImageApiError(
          0,
          'Connection lost. Check the library before retrying; the image may have been saved.',
          true,
        ),
      );
    xhr.ontimeout = () =>
      reject(
        new ImageApiError(
          0,
          'Upload timed out. Check the library before retrying; the image may have been saved.',
          true,
        ),
      );
    xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
    xhr.onloadend = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    xhr.send(file);
  });
}
