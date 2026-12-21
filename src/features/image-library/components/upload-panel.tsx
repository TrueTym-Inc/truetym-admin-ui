'use client';

import { useEffect, useRef, useState } from 'react';
import { ImageApiError, uploadImage } from '@/features/image-library/client/api';
import { toast } from 'sonner';

interface PendingImage {
  id: string;
  file: File;
  preview: string;
  state: 'pending' | 'uploading' | 'done' | 'failed';
  progress: number;
  error?: string;
  url?: string;
}

export function UploadPanel({
  token,
  onUploaded,
  onUnauthorized,
}: {
  token: string;
  onUploaded: () => Promise<void>;
  onUnauthorized: () => void;
}) {
  const [queue, setQueue] = useState<PendingImage[]>([]);
  const [busy, setBusy] = useState(false);
  const queueRef = useRef(queue);
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  queueRef.current = queue;

  useEffect(
    () => () => {
      controller.current?.abort();
      for (const item of queueRef.current) URL.revokeObjectURL(item.preview);
    },
    [],
  );

  function select(files: File[]) {
    if (running.current) return;
    const next = [...queueRef.current];
    for (const file of files) {
      if (next.length >= 20) {
        toast.error('Choose up to 20 images. Clear the queue to add more.');
        break;
      }
      if (
        !/\.(jpe?g|png|webp|avif|gif)$/i.test(file.name) ||
        !file.size ||
        file.size > 10 * 1024 * 1024
      ) {
        toast.error(`${file.name}: choose a supported image up to 10 MB.`);
        continue;
      }
      if (
        next.some(
          (item) =>
            item.file.name === file.name &&
            item.file.size === file.size &&
            item.file.lastModified === file.lastModified,
        )
      )
        continue;
      next.push({
        id: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file),
        state: 'pending',
        progress: 0,
      });
    }
    queueRef.current = next;
    setQueue(next);
  }

  function update(id: string, patch: Partial<PendingImage>) {
    setQueue((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  async function run(retryId?: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const active = new AbortController();
    controller.current = active;
    let uploaded = 0;
    try {
      for (const item of queueRef.current.filter((entry) =>
        retryId ? entry.id === retryId : entry.state === 'pending',
      )) {
        if (active.signal.aborted) break;
        update(item.id, { state: 'uploading', progress: 0, error: undefined });
        try {
          const image = await uploadImage(
            item.file,
            token,
            (progress) => update(item.id, { progress }),
            active.signal,
          );
          if (active.signal.aborted) break;
          update(item.id, { state: 'done', url: image.url });
          uploaded++;
        } catch (error) {
          if (active.signal.aborted) break;
          update(item.id, {
            state: 'failed',
            error: error instanceof Error ? error.message : 'Upload failed.',
          });
          if (error instanceof ImageApiError && error.status === 401) {
            onUnauthorized();
            break;
          }
          if (error instanceof ImageApiError && [403, 429, 503].includes(error.status)) break;
        }
      }
      if (uploaded && !active.signal.aborted) {
        toast.success(
          `${uploaded} image${uploaded === 1 ? '' : 's'} uploaded. URLs are saved in the library.`,
        );
        await onUploaded();
      }
    } finally {
      running.current = false;
      if (!active.signal.aborted) setBusy(false);
    }
  }

  function clear() {
    if (running.current) return;
    queue.forEach((item) => URL.revokeObjectURL(item.preview));
    queueRef.current = [];
    setQueue([]);
  }

  return (
    <section aria-label="Upload images" className="rounded-xl border border-gray-200 bg-white p-5">
      <input
        ref={input}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,.avif,.gif"
        className="sr-only"
        aria-label="Choose images"
        disabled={busy}
        onChange={(event) => {
          select(Array.from(event.target.files || []));
          event.target.value = '';
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          select(Array.from(event.dataTransfer.files));
        }}
        className="w-full rounded-lg border-2 border-dashed border-teal-200 bg-teal-50/50 p-8 text-center disabled:opacity-50"
      >
        <span className="block font-semibold text-teal-900">
          Drop images here, or click to browse
        </span>
        <span className="mt-2 block text-sm text-gray-600">
          JPEG, PNG, WebP, AVIF or GIF · Up to 10 MB each · 20 images per batch
        </span>
      </button>
      {queue.length > 0 && (
        <>
          <ul className="mt-4 max-h-80 space-y-3 overflow-auto" aria-live="polite">
            {queue.map((item) => (
              <li key={item.id} className="flex items-center gap-3 rounded-lg border p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.preview} alt="" className="h-12 w-12 rounded object-contain" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.file.name}</p>
                  <p
                    className={`text-xs ${item.state === 'failed' ? 'text-red-700' : 'text-gray-600'}`}
                  >
                    {item.error ||
                      (item.state === 'done'
                        ? 'Uploaded — URL saved in the library'
                        : item.state === 'uploading'
                          ? item.progress === 100
                            ? 'Saving image…'
                            : `Uploading ${item.progress}%`
                          : 'Ready to upload')}
                  </p>
                  {item.state === 'uploading' && (
                    <progress
                      max={100}
                      value={item.progress}
                      aria-label={`Upload progress for ${item.file.name}`}
                      className="mt-1 h-2 w-full"
                    />
                  )}
                </div>
                {item.state === 'failed' && (
                  <button
                    type="button"
                    disabled={busy}
                    className="text-sm underline"
                    onClick={() => void run(item.id)}
                  >
                    Retry
                  </button>
                )}
                {item.url && (
                  <button
                    type="button"
                    className="text-sm underline"
                    onClick={() =>
                      void navigator.clipboard.writeText(item.url!).then(
                        () => toast.success('Image URL copied'),
                        () => toast.error('Copy the URL from the library below.'),
                      )
                    }
                  >
                    Copy URL
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              disabled={busy || !queue.some((item) => item.state === 'pending')}
              onClick={() => void run()}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {busy ? 'Uploading…' : 'Upload images'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={clear}
              className="rounded-md border px-4 py-2 text-sm disabled:opacity-50"
            >
              Clear queue
            </button>
          </div>
        </>
      )}
    </section>
  );
}
