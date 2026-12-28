'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminRole } from '@/constants/admin-role';
import { fetchImages, ImageApiError } from '@/features/image-library/client/api';
import { ImageCard } from '@/features/image-library/components/image-card';
import { LibraryToolbar } from '@/features/image-library/components/library-toolbar';
import { UploadPanel } from '@/features/image-library/components/upload-panel';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { motion, MotionConfig, useReducedMotion } from 'framer-motion';
import { ArrowDown, ArrowUp, SearchX } from 'lucide-react';

import { getAuthToken } from '@/lib/auth-token';

export function ImageLibrary({ userId, role }: { userId: string; role: AdminRole }) {
  const router = useRouter();
  const client = useQueryClient();
  const [token, setToken] = useState('');
  const [sessionReady, setSessionReady] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [uploadedWithFilter, setUploadedWithFilter] = useState(false);
  const pageTop = useRef<HTMLHeadingElement>(null);
  const reducedMotion = useReducedMotion();
  function goToTop() {
    pageTop.current?.focus({ preventScroll: true });
    pageTop.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }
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
    staleTime: 30_000,
    gcTime: 120_000,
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
    <MotionConfig reducedMotion="user">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6 lg:px-8"
      >
        <header>
          <h1
            ref={pageTop}
            tabIndex={-1}
            className="scroll-mt-6 text-xl font-semibold text-gray-900 outline-none"
          >
            Image Library
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-gray-500">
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
                  setUploadedWithFilter(Boolean(query));
                  await client.invalidateQueries(
                    { queryKey: ['image-library', userId] },
                    { throwOnError: true },
                  );
                }}
              />
            )}
            <section aria-label="Saved images" className="space-y-4" aria-busy={library.isFetching}>
              <h2 className="text-sm font-semibold text-gray-900">Saved images</h2>
              <LibraryToolbar
                search={search}
                onSearch={setSearch}
                count={images.length}
                fetching={library.isFetching}
                onRefresh={() => void library.refetch()}
                onTop={goToTop}
              />
              {uploadedWithFilter && query && (
                <p role="status" className="rounded-md bg-teal-50 p-3 text-sm text-teal-900">
                  Your search is still active and may hide newly uploaded images.{' '}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      setSearch('');
                      setQuery('');
                      setUploadedWithFilter(false);
                    }}
                  >
                    Clear search to see all images
                  </button>
                </p>
              )}
              {(search.trim() !== query || (library.isFetching && !library.isPending)) && (
                <p role="status" className="text-sm text-gray-600">
                  {search.trim() ? 'Searching images…' : 'Refreshing images…'}
                </p>
              )}
              {library.isPending && (
                <div role="status">
                  <span className="sr-only">Loading images…</span>
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 6 }, (_, index) => (
                      <div
                        key={index}
                        aria-hidden="true"
                        className="h-80 rounded-2xl border border-gray-200 bg-white p-3"
                      >
                        <div className="h-44 rounded-xl bg-gray-100 motion-safe:animate-pulse" />
                        <div className="mt-5 h-3 w-2/3 rounded bg-gray-100" />
                        <div className="mt-3 h-3 w-1/3 rounded bg-gray-100" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {library.isError && (
                <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-800">
                  {library.error.message}
                </p>
              )}
              {!library.isPending && !library.isError && images.length === 0 && (
                <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center text-sm text-gray-500">
                  <SearchX aria-hidden="true" className="mx-auto mb-4 h-8 w-8 text-teal-600" />
                  <p className="mb-2 text-base font-semibold text-gray-900">
                    {query ? 'No images found' : 'Your collection starts here'}
                  </p>
                  <p>
                    {query
                      ? 'No matches in the images searched so far.'
                      : 'No images yet. Upload your first production asset above.'}
                  </p>
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        setQuery('');
                      }}
                      className="mt-4 rounded-lg bg-teal-50 px-4 py-2 font-medium text-teal-800 hover:bg-teal-100"
                    >
                      Clear search
                    </button>
                  )}
                </div>
              )}
              <motion.div
                initial={false}
                animate={{ opacity: search.trim() !== query ? 0.65 : 1 }}
                className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3"
              >
                {images.map((image) => (
                  <ImageCard key={image.key} image={image} />
                ))}
              </motion.div>
              {library.hasNextPage && (
                <button
                  type="button"
                  disabled={library.isFetching}
                  onClick={() => void library.fetchNextPage()}
                  className="mx-auto flex items-center gap-2 rounded-xl border border-teal-200 bg-white px-6 py-3 text-sm font-medium text-teal-800 transition-colors hover:bg-teal-50 disabled:opacity-50"
                >
                  <ArrowDown aria-hidden="true" className="h-4 w-4" />
                  {library.isFetchingNextPage
                    ? 'Loading…'
                    : query
                      ? 'Search more images'
                      : 'Load more images'}
                </button>
              )}
              <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-gray-200 pt-5">
                <p className="max-w-2xl text-xs leading-relaxed text-gray-500">
                  All authorized team members see the same library. Search scans up to 150 saved
                  images per request; use “Search more images” to continue.
                </p>
                <button
                  type="button"
                  onClick={goToTop}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-teal-800 hover:bg-teal-50"
                >
                  <ArrowUp aria-hidden="true" className="h-4 w-4" />
                  Back to top
                </button>
              </footer>
            </section>
          </>
        )}
      </motion.div>
    </MotionConfig>
  );
}
