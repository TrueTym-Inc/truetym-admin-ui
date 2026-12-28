'use client';

import { useEffect, useRef, useState } from 'react';
import type { ImageItem } from '@/features/image-library/contracts';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Copy, ExternalLink, ImageOff } from 'lucide-react';
import { toast } from 'sonner';

export function ImageCard({ image }: { image: ImageItem }) {
  const [copied, setCopied] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const urlField = useRef<HTMLInputElement>(null);
  const reducedMotion = useReducedMotion();
  useEffect(() => () => clearTimeout(reset.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(image.url);
      setCopied(true);
      clearTimeout(reset.current);
      reset.current = setTimeout(() => setCopied(false), 2000);
      toast.success('Image URL copied');
    } catch {
      urlField.current?.focus();
      urlField.current?.select();
      toast.error('Unable to copy. Select and copy the URL below.');
    }
  }
  return (
    <motion.article
      whileHover={reducedMotion ? undefined : { y: -3 }}
      transition={{ duration: 0.18 }}
      className="group overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-shadow focus-within:ring-2 focus-within:ring-teal-300 hover:shadow-lg hover:shadow-teal-950/5"
    >
      <a
        href={image.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${image.name}`}
        className="relative flex h-40 items-center justify-center overflow-hidden border-b border-gray-100 bg-gray-50 outline-none"
      >
        {previewFailed ? (
          <span className="flex flex-col items-center gap-2 text-xs text-gray-500">
            <ImageOff aria-hidden="true" className="h-7 w-7 text-gray-400" />
            Preview unavailable — open original
          </span>
        ) : (
          <>
            {/* Originals are already served by the CDN; avoid proxying library thumbnails through Next. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image.url}
              alt={image.name}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setPreviewFailed(true)}
              className="h-full w-full object-contain p-3"
            />
          </>
        )}
        <span
          aria-hidden="true"
          className="absolute top-2 right-2 rounded-md bg-white/95 p-1.5 text-teal-800 shadow-sm transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
        >
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
        </span>
      </a>
      <div className="p-3">
        <h3 className="truncate text-sm font-medium text-gray-900" title={image.name}>
          {image.name}
        </h3>
        <p className="mt-1 text-xs text-gray-500">
          {(image.size / 1024).toFixed(1)} KB ·{' '}
          {image.uploadedAt
            ? new Date(image.uploadedAt).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })
            : 'Saved image'}
        </p>
        <div className="mt-3 flex items-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50 focus-within:border-teal-400 focus-within:ring-2 focus-within:ring-teal-100">
          <input
            ref={urlField}
            aria-label={`URL for ${image.name}`}
            readOnly
            value={image.url}
            onFocus={(event) => event.currentTarget.select()}
            className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-xs text-gray-500 outline-none"
          />
          <button
            type="button"
            aria-label={copied ? 'URL copied' : 'Copy URL'}
            title={copied ? 'URL copied' : 'Copy URL'}
            onClick={() => void copy()}
            className={`flex h-10 w-10 shrink-0 items-center justify-center border-l border-gray-200 transition-colors focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-inset ${copied ? 'bg-teal-50 text-teal-800' : 'text-gray-600 hover:bg-teal-50 hover:text-teal-800'}`}
          >
            {copied ? (
              <Check aria-hidden="true" className="h-4 w-4" />
            ) : (
              <Copy aria-hidden="true" className="h-4 w-4" />
            )}
          </button>
        </div>
        <span role="status" className="sr-only">
          {copied ? `URL copied for ${image.name}` : ''}
        </span>
      </div>
    </motion.article>
  );
}
