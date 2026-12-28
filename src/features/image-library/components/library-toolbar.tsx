'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUp, Loader2, RefreshCw, Search, X } from 'lucide-react';

interface LibraryToolbarProps {
  search: string;
  onSearch: (value: string) => void;
  count: number;
  fetching: boolean;
  onRefresh: () => void;
  onTop: () => void;
}

export function LibraryToolbar({
  search,
  onSearch,
  count,
  fetching,
  onRefresh,
  onTop,
}: LibraryToolbarProps) {
  const anchor = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const reducedMotion = useReducedMotion();
  const [position, setPosition] = useState({ floating: false, left: 0, width: 0 });

  useEffect(() => {
    let frame = 0;
    function measure() {
      if (!anchor.current) return;
      const rect = anchor.current.getBoundingClientRect();
      const next = { floating: rect.bottom < 12, left: rect.left, width: rect.width };
      setPosition((previous) =>
        previous.floating === next.floating &&
        previous.left === next.left &&
        previous.width === next.width
          ? previous
          : next,
      );
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(anchor.current!);
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', schedule);
    measure();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return (
    <div ref={anchor} className="relative h-[124px] sm:h-[80px]">
      <motion.div
        layout
        layoutRoot={position.floating}
        transition={{ layout: { duration: reducedMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] } }}
        style={
          position.floating
            ? { position: 'fixed', top: 12, left: position.left, width: position.width }
            : { position: 'relative' }
        }
        data-floating={position.floating}
        className={`z-30 flex flex-wrap items-center gap-3 rounded-2xl border bg-white/95 p-3 backdrop-blur-xl sm:flex-nowrap ${position.floating ? 'border-teal-200 shadow-xl shadow-teal-950/10' : 'border-gray-200 shadow-sm'}`}
      >
        <div className="relative min-w-0 flex-1 basis-full sm:basis-auto">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-teal-700"
          />
          <label htmlFor="library-search" className="sr-only">
            Search images
          </label>
          <input
            ref={field}
            id="library-search"
            type="search"
            value={search}
            maxLength={100}
            onChange={(event) => onSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onSearch('');
            }}
            placeholder="Find an image by filename…"
            className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50/80 pr-11 pl-10 text-sm transition-colors outline-none focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-100 [&::-webkit-search-cancel-button]:appearance-none"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                onSearch('');
                field.current?.focus();
              }}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-2 text-gray-500 hover:bg-gray-200 focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
        <span className="mr-auto text-xs whitespace-nowrap text-gray-500 sm:mr-0">
          {count} shown
        </span>
        <button
          type="button"
          disabled={fetching}
          onClick={onRefresh}
          className="inline-flex h-11 items-center gap-2 rounded-xl border border-gray-200 px-3 text-sm font-medium text-gray-700 transition-colors hover:border-teal-300 hover:bg-teal-50 focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-50"
        >
          {fetching ? (
            <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
          ) : (
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
          )}
          <span className="hidden lg:inline">Refresh library</span>
          <span className="lg:hidden">Refresh</span>
        </button>
        {position.floating && (
          <button
            type="button"
            onClick={onTop}
            aria-label="Back to top"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white hover:bg-teal-800 focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            <ArrowUp aria-hidden="true" className="h-5 w-5" />
          </button>
        )}
      </motion.div>
    </div>
  );
}
