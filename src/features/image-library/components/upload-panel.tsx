'use client';

import { useEffect, useRef, useState } from 'react';
import { ImageApiError, uploadImage } from '@/features/image-library/client/api';
import { MAX_BATCH_IMAGES, MAX_IMAGE_BYTES } from '@/features/image-library/limits';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronDown, CloudUpload, FileImage, Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';

interface PendingImage {
  id: string;
  file: File;
  preview: string;
  state: 'pending' | 'uploading' | 'done' | 'failed' | 'uncertain';
  progress: number;
  error?: string;
  url?: string;
  retryConfirmed?: boolean;
}

function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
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
  const [refreshError, setRefreshError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [selectionErrors, setSelectionErrors] = useState<string[]>([]);
  const [queueOpen, setQueueOpen] = useState(true);
  const reducedMotion = useReducedMotion();
  const dragDepth = useRef(0);
  const queueRef = useRef(queue);
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      controller.current?.abort();
      for (const item of queueRef.current) URL.revokeObjectURL(item.preview);
    },
    [],
  );

  function commit(next: PendingImage[]) {
    queueRef.current = next;
    setQueue(next);
  }

  function select(files: File[]) {
    if (running.current || files.length === 0) return;
    const rejected: string[] = [];
    setQueueOpen(true);
    // Keep the last batch's copy links until a new selection, but never let
    // completed uploads consume the next batch's capacity.
    for (const item of queueRef.current) {
      if (item.state === 'done') URL.revokeObjectURL(item.preview);
    }
    const next = queueRef.current.filter((item) => item.state !== 'done');
    for (const file of files) {
      if (
        !/\.(jpe?g|png|webp|avif|gif)$/i.test(file.name) ||
        !file.size ||
        file.size > MAX_IMAGE_BYTES
      ) {
        const message = `${file.name} (${fileSize(file.size)}): choose a non-empty JPEG, PNG, WebP, AVIF or GIF up to 10 MiB.`;
        rejected.push(message);
        toast.error(message);
        continue;
      }
      const existing = next.findIndex(
        (item) =>
          item.file.name === file.name &&
          item.file.size === file.size &&
          item.file.lastModified === file.lastModified,
      );
      if (existing !== -1) {
        if (next[existing].state === 'failed') {
          next[existing] = { ...next[existing], state: 'pending', error: undefined, progress: 0 };
        } else {
          toast.info(
            next[existing].state === 'uncertain'
              ? `${file.name}: check the library before retrying this upload.`
              : `${file.name} is already queued.`,
          );
        }
        continue;
      }
      if (next.length >= MAX_BATCH_IMAGES) {
        toast.error(
          `Choose up to ${MAX_BATCH_IMAGES} images per batch. Remove queued files to add more.`,
        );
        break;
      }
      next.push({
        id: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file),
        state: 'pending',
        progress: 0,
      });
    }
    setSelectionErrors(rejected);
    commit(next);
  }

  function update(id: string, patch: Partial<PendingImage>) {
    commit(queueRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  async function refreshLibrary() {
    setRefreshError('');
    try {
      await onUploaded();
    } catch {
      setRefreshError(
        'Uploads have finished, but the library could not refresh. Saved images do not need uploading again. Use Refresh library below.',
      );
    }
  }

  async function run(mode: 'pending' | 'failed' = 'pending', retryId?: string) {
    if (running.current) return;
    const selected = queueRef.current.filter((entry) =>
      retryId
        ? entry.id === retryId &&
          (entry.state === 'failed' || (entry.state === 'uncertain' && entry.retryConfirmed))
        : entry.state === mode,
    );
    if (selected.length === 0) return;
    running.current = true;
    setBusy(true);
    const active = new AbortController();
    controller.current = active;
    let uploaded = 0;
    let failed = 0;
    let uncertain = 0;
    let unauthorized = false;
    try {
      for (const item of selected) {
        if (active.signal.aborted) break;
        update(item.id, {
          state: 'uploading',
          progress: 0,
          error: undefined,
          retryConfirmed: false,
        });
        try {
          const image = await uploadImage(
            item.file,
            token,
            (progress) => update(item.id, { progress }),
            active.signal,
          );
          if (active.signal.aborted) break;
          update(item.id, { state: 'done', url: image.url, progress: 100 });
          uploaded++;
        } catch (error) {
          if (active.signal.aborted) break;
          const unconfirmed = !(error instanceof ImageApiError) || error.outcomeUncertain;
          if (unconfirmed) uncertain++;
          else failed++;
          update(item.id, {
            state: unconfirmed ? 'uncertain' : 'failed',
            error: error instanceof Error ? error.message : 'Upload failed.',
          });
          if (error instanceof ImageApiError && error.status === 401) {
            unauthorized = true;
            onUnauthorized();
            break;
          }
          if (
            unconfirmed ||
            (error instanceof ImageApiError && [403, 429, 503].includes(error.status))
          )
            break;
        }
      }
    } finally {
      running.current = false;
      if (!active.signal.aborted) setBusy(false);
    }
    if (active.signal.aborted || unauthorized) return;
    const remaining = selected.length - uploaded - failed - uncertain;
    const summary = `${uploaded} uploaded, ${failed} failed${uncertain ? `, ${uncertain} unconfirmed` : ''}${remaining ? `, ${remaining} not attempted` : ''}.`;
    if (failed || uncertain || remaining) toast.warning(summary);
    else
      toast.success(
        `${uploaded} image${uploaded === 1 ? '' : 's'} uploaded. URLs are saved in the library.`,
      );
    // Library refresh latency must not lock the next upload batch. A refresh
    // failure must never turn a successfully saved file into a failed upload.
    if (uploaded || uncertain) await refreshLibrary();
  }

  function clear() {
    if (running.current) return;
    queueRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
    commit([]);
    setSelectionErrors([]);
  }

  function remove(id: string) {
    if (running.current) return;
    const item = queueRef.current.find((entry) => entry.id === id);
    if (item) URL.revokeObjectURL(item.preview);
    commit(queueRef.current.filter((entry) => entry.id !== id));
  }

  const pending = queue.filter((item) => item.state === 'pending').length;
  const failed = queue.filter((item) => item.state === 'failed').length;
  const uncertain = queue.filter((item) => item.state === 'uncertain').length;
  const completed = queue.filter((item) => item.state === 'done').length;
  const progress = queue.length
    ? Math.round(
        queue.reduce(
          (sum, item) =>
            sum + (item.state === 'done' ? 100 : item.state === 'uploading' ? item.progress : 0),
          0,
        ) / queue.length,
      )
    : 0;

  return (
    <motion.section
      initial={{ opacity: 0, y: reducedMotion ? 0 : 10 }}
      animate={{ opacity: 1, y: 0 }}
      aria-label="Upload images"
      className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"
    >
      <div className="p-3 sm:p-4">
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
        <motion.button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          onDragEnter={(event) => {
            event.preventDefault();
            dragDepth.current++;
            if (!busy) setDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (dragDepth.current === 0) setDragging(false);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            dragDepth.current = 0;
            setDragging(false);
            select(Array.from(event.dataTransfer.files));
          }}
          animate={{
            backgroundColor: dragging ? '#ccfbf1' : '#f0fdfa',
            borderColor: dragging ? '#0d9488' : '#99f6e4',
          }}
          whileTap={reducedMotion || busy ? undefined : { scale: 0.995 }}
          className="group flex w-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-4 text-center outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 sm:flex-row sm:gap-4 sm:text-left"
        >
          <motion.span
            animate={{ y: dragging && !reducedMotion ? -4 : 0 }}
            className="shrink-0 text-teal-700"
          >
            <CloudUpload aria-hidden="true" className="h-6 w-6" />
          </motion.span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-teal-900">
              {busy
                ? 'Uploading images'
                : dragging
                  ? 'Drop to add these images'
                  : 'Drop images here, or click to browse'}
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-gray-500">
              JPEG, PNG, WebP, AVIF or GIF · 10 MiB each · {MAX_BATCH_IMAGES} per batch
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white group-hover:bg-teal-800">
            <Plus aria-hidden="true" className="h-4 w-4" />
            {busy ? 'Upload in progress' : 'Choose images'}
          </span>
        </motion.button>
        {selectionErrors.length > 0 && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="font-semibold">Some files weren&apos;t added</p>
              <button
                type="button"
                aria-label="Dismiss file selection errors"
                onClick={() => setSelectionErrors([])}
                className="rounded p-1 hover:bg-amber-100"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
            <ul className="max-h-32 list-inside list-disc space-y-1 overflow-auto break-words">
              {selectionErrors.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
          </div>
        )}
        {refreshError && (
          <p role="alert" className="mt-3 text-sm text-amber-800">
            {refreshError}
          </p>
        )}
        {queue.length > 0 && (
          <>
            <div className="mt-5 flex items-start justify-between gap-3">
              <div>
                <p className="mb-1 text-sm font-semibold text-gray-900">
                  {busy
                    ? 'Uploading your selection'
                    : completed === queue.length
                      ? 'Batch complete'
                      : 'Your upload queue'}
                </p>
                <p role="status" className="text-xs leading-relaxed text-gray-600">
                  {pending} ready · {completed} uploaded · {failed} failed
                  {uncertain > 0 ? ` · ${uncertain} need checking in the library` : ''}
                  {!busy &&
                    pending === 0 &&
                    failed === 0 &&
                    uncertain === 0 &&
                    ' · Batch complete. Choose more images to start another batch.'}
                </p>
              </div>
              <button
                type="button"
                aria-expanded={queueOpen}
                aria-controls="image-upload-queue"
                onClick={() => setQueueOpen(!queueOpen)}
                className="flex shrink-0 items-center gap-1 rounded-lg p-2 text-xs text-gray-500 hover:bg-gray-50"
              >
                {queueOpen ? 'Hide files' : 'Show files'}
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 transition-transform motion-reduce:transition-none ${queueOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </div>
            {busy && (
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-xs text-teal-800">
                  <span>
                    {completed} of {queue.length} saved
                  </span>
                  <span>{progress}% transferred</span>
                </div>
                <progress
                  max={100}
                  value={progress}
                  aria-label="Batch upload progress"
                  className="h-1.5 w-full accent-teal-600"
                />
              </div>
            )}
            <motion.div
              id="image-upload-queue"
              initial={false}
              animate={{ height: queueOpen ? 'auto' : 0, opacity: queueOpen ? 1 : 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.2 }}
              inert={!queueOpen}
              className="overflow-hidden"
            >
              <ul
                className="mt-4 max-h-80 space-y-2 overflow-auto overscroll-contain pr-1"
                aria-live="polite"
              >
                <AnimatePresence initial={false}>
                  {queue.map((item) => (
                    <motion.li
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: reducedMotion ? 0 : 0.15 }}
                      key={item.id}
                      className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 sm:flex-nowrap ${item.state === 'failed' || item.state === 'uncertain' ? 'border-amber-200 bg-amber-50/30' : item.state === 'done' ? 'border-teal-100 bg-teal-50/30' : 'border-gray-200'}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.preview} alt="" className="h-12 w-12 rounded object-contain" />
                      <div className="min-w-0 flex-1 basis-1/2">
                        <p className="truncate text-sm font-medium">{item.file.name}</p>
                        <p className="text-xs text-gray-500">{fileSize(item.file.size)}</p>
                        <p
                          className={`text-xs ${item.state === 'failed' || item.state === 'uncertain' ? 'text-red-700' : 'text-gray-600'}`}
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
                        {item.state === 'uncertain' && (
                          <label className="mt-2 flex items-start gap-2 text-xs text-gray-700">
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={Boolean(item.retryConfirmed)}
                              onChange={(event) =>
                                update(item.id, { retryConfirmed: event.target.checked })
                              }
                            />
                            I checked the library; this image is missing.
                          </label>
                        )}
                      </div>
                      <span className="hidden sm:block">
                        {item.state === 'done' ? (
                          <Check aria-label="Saved" className="h-4 w-4 text-teal-600" />
                        ) : item.state === 'uploading' ? (
                          <Loader2
                            aria-label="Uploading"
                            className="h-4 w-4 text-teal-600 motion-safe:animate-spin"
                          />
                        ) : (
                          <FileImage aria-hidden="true" className="h-4 w-4 text-gray-400" />
                        )}
                      </span>
                      {(item.state === 'failed' || item.state === 'uncertain') && (
                        <button
                          type="button"
                          disabled={busy || (item.state === 'uncertain' && !item.retryConfirmed)}
                          className="rounded-lg px-2 py-2 text-xs font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-40"
                          onClick={() => void run('failed', item.id)}
                        >
                          Retry
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Remove ${item.file.name} from queue`}
                        className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40"
                        onClick={() => remove(item.id)}
                      >
                        <X aria-hidden="true" className="h-4 w-4" />
                      </button>
                      {item.url && (
                        <button
                          type="button"
                          className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs font-medium text-teal-800 hover:bg-teal-50"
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
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </motion.div>
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4">
              {(pending > 0 || busy) && (
                <button
                  type="button"
                  disabled={busy || pending === 0}
                  onClick={() => void run()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
                  ) : (
                    <CloudUpload aria-hidden="true" className="h-4 w-4" />
                  )}
                  {busy ? 'Uploading…' : `Upload images (${pending})`}
                </button>
              )}
              {failed > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('failed')}
                  className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  Retry failed ({failed})
                </button>
              )}
              {uncertain > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void refreshLibrary()}
                  className="rounded-md border px-4 py-2 text-sm"
                >
                  Check uploaded images
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={clear}
                className="ml-auto rounded-xl border border-gray-200 px-4 py-2.5 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                Clear queue
              </button>
            </div>
          </>
        )}
      </div>
    </motion.section>
  );
}
