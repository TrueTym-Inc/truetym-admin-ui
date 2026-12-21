'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminRole } from '@/constants/admin-role';
import { fetchImages, ImageApiError } from '@/features/image-library/client/api';
import { ImageCard } from '@/features/image-library/components/image-card';
import { UploadPanel } from '@/features/image-library/components/upload-panel';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';

import { getAuthToken } from '@/lib/auth-token';

export function ImageLibrary({ userId, role }: { userId: string; role: AdminRole }) {
  const router = useRouter();
  const client = useQueryClient();
  const [token, setToken] = useState('');
  const [sessionReady, setSessionReady] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    setToken(getAuthToken() || '');
    setSessionReady(true);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const library = useInfiniteQuery({
    queryKey: ['image-library', userId, query],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => fetchImages(token, query, pageParam, signal),
    getNextPageParam: (page) => page.cursor || undefined,
    enabled: Boolean(token),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  function signIn() {
    client.removeQueries({ queryKey: ['image-library'] });
    router.replace('/login');
  }
  const expired = library.error instanceof ImageApiError && library.error.status === 401;
  const images = Array.from(
    new Map(
      (library.data?.pages.flatMap((page) => page.images) || []).map((image) => [image.key, image]),
    ).values(),
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold text-gray-900">Image Library</h1>
        <p className="mt-2 text-sm text-gray-600">
          Production assets for truetym.com and the admin UI. Upload once, find it anytime, and copy
          a permanent CDN URL.
        </p>
        <p className="mt-1 text-xs text-gray-500">
          Use production images only. Originals are preserved; this is not a testing or personal
          file store.
        </p>
      </header>
      {!sessionReady ? (
        <p role="status">Loading your session…</p>
      ) : !token || expired ? (
        <div role="alert" className="rounded-lg border p-5">
          <p>Please sign in again to access the image library.</p>
          <button type="button" onClick={signIn} className="mt-3 text-teal-700 underline">
            Go to login
          </button>
        </div>
      ) : (
        <>
          {role !== AdminRole.VIEW_ONLY && (
            <UploadPanel
              token={token}
              onUnauthorized={signIn}
              onUploaded={async () => {
                await client.invalidateQueries({ queryKey: ['image-library', userId] });
              }}
            />
          )}
          <section aria-label="Saved images" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <label className="block w-full max-w-sm text-sm font-medium">
                Search images
                <input
                  type="search"
                  value={search}
                  maxLength={100}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search by filename"
                  className="mt-2 w-full rounded-md border bg-white px-3 py-2 font-normal"
                />
              </label>
              <button
                type="button"
                disabled={library.isFetching}
                onClick={() => void library.refetch()}
                className="rounded-md border bg-white px-4 py-2 text-sm disabled:opacity-50"
              >
                Refresh library
              </button>
            </div>
            {library.isPending && <p role="status">Loading images…</p>}
            {library.isError && (
              <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-800">
                {library.error.message}
              </p>
            )}
            {!library.isPending && !library.isError && images.length === 0 && (
              <p className="rounded-xl border border-dashed p-10 text-center text-sm text-gray-500">
                {query
                  ? 'No matches in the images searched so far.'
                  : 'No images yet. Upload your first production asset above.'}
              </p>
            )}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {images.map((image) => (
                <ImageCard key={image.key} image={image} />
              ))}
            </div>
            {library.hasNextPage && (
              <button
                type="button"
                disabled={library.isFetching}
                onClick={() => void library.fetchNextPage()}
                className="rounded-md border bg-white px-4 py-2 text-sm disabled:opacity-50"
              >
                {library.isFetchingNextPage
                  ? 'Loading…'
                  : query
                    ? 'Search more images'
                    : 'Load more images'}
              </button>
            )}
            <p className="text-xs text-gray-500">
              All authorized team members see the same library. Search scans up to 150 saved images
              per request; use “Search more images” to continue.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
