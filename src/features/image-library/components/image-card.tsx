'use client';

import type { ImageItem } from '@/features/image-library/contracts';
import { toast } from 'sonner';

export function ImageCard({ image }: { image: ImageItem }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(image.url);
      toast.success('Image URL copied');
    } catch {
      toast.error('Unable to copy. Select and copy the URL below.');
    }
  }
  return (
    <article className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <a
        href={image.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${image.name}`}
      >
        {/* Originals are already served by the CDN; avoid proxying library thumbnails through Next. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image.url}
          alt={image.name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-44 w-full bg-gray-50 object-contain p-3"
        />
      </a>
      <div className="space-y-3 p-4">
        <h2 className="truncate text-sm font-semibold" title={image.name}>
          {image.name}
        </h2>
        <p className="text-xs text-gray-500">
          {(image.size / 1024).toFixed(1)} KB ·{' '}
          {image.uploadedAt ? new Date(image.uploadedAt).toLocaleDateString() : 'Saved image'}
        </p>
        <input
          aria-label={`URL for ${image.name}`}
          readOnly
          value={image.url}
          onFocus={(event) => event.currentTarget.select()}
          className="w-full rounded-md border bg-gray-50 p-2 text-xs"
        />
        <button
          type="button"
          onClick={() => void copy()}
          className="w-full rounded-md border px-3 py-2 text-sm font-medium hover:bg-gray-50"
        >
          Copy URL
        </button>
      </div>
    </article>
  );
}
