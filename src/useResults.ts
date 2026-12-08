import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAttrs, fetchNft, fetchRecent, lookup, search } from './api.ts';
import type { Coverage, NftItem, RecentFilters, SearchMode, SearchQuery, SearchResponse } from '../shared/types.ts';

export type ResultsRequest =
  | { kind: 'search'; query: SearchQuery }
  | { kind: 'recent'; filters: RecentFilters }
  | { kind: 'lookup'; text: string };

export interface ResultsState {
  items: NftItem[];
  total: number | null;
  totalApprox: boolean;
  mode: SearchMode | null;
  notes: string[];
  coverage: Coverage | null;
  /** "Just upgraded" feed: numbers per gift. */
  counts: Record<string, number> | null;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  hasMore: boolean;
  /** Live mode: items that appeared on the first page since it was loaded, not shown yet. */
  fresh: NftItem[];
  /** Slugs (lower case) of items added by live updates, for a short highlight. */
  added: ReadonlySet<string>;
  /** Puts the pending fresh items on top of the list. */
  showFresh: () => void;
  loadMore: () => void;
  retry: () => void;
}

const slugKey = (i: NftItem) => i.slug.toLowerCase();

/** Items whose model, backdrop and symbol are read from the NFT itself: the whole upgrades feed, and lots that came without them. */
const needAttrs = (req: ResultsRequest, items: NftItem[]) =>
  req.kind === 'recent' ? items : req.kind === 'search' ? items.filter((i) => i.listing && !i.model) : [];

function run(req: ResultsRequest, cursor: string | null, signal: AbortSignal): Promise<SearchResponse> {
  if (req.kind === 'recent') return fetchRecent(req.filters, cursor, signal);
  if (req.kind === 'lookup') return lookup(req.text, signal);
  return search(req.query, cursor, signal);
}

// Pasted links: Fragment has metadata for only some gifts, so fill in the rest
// one by one from the single-gift endpoint (it is rate-limited server-side).
async function fillMissing(items: NftItem[], signal: AbortSignal, setItems: (fn: (prev: NftItem[]) => NftItem[]) => void) {
  const todo = items.filter((i) => !i.model && !i.missing && !i.fetchedAt).slice(0, 25);
  for (const it of todo) {
    if (signal.aborted) return;
    const full = await fetchNft(it.slug, signal).catch(() => null);
    if (signal.aborted || !full) continue;
    const slug = it.slug.toLowerCase();
    setItems((prev) => prev.map((p) => (p.slug.toLowerCase() === slug ? { ...p, ...full } : p)));
  }
}

// The upgrades feed (the scheduled job recognises most numbers, the newest ones
// are read here) and lots that came without attributes: a few at a time, as shown.
async function fillAttrs(items: NftItem[], signal: AbortSignal, setItems: (fn: (prev: NftItem[]) => NftItem[]) => void) {
  const todo = items.filter((i) => !i.model);
  let next = 0;
  const worker = async () => {
    while (next < todo.length && !signal.aborted) {
      const it = todo[next++];
      const full = await fetchAttrs(it.slug, signal).catch(() => null);
      if (signal.aborted) return;
      const slug = it.slug.toLowerCase();
      // fetchedAt marks a number that was read but not recognised.
      const patch: Partial<NftItem> = full?.model
        ? { model: full.model, backdrop: full.backdrop, symbol: full.symbol, crafted: full.crafted }
        : { backdrop: full?.backdrop ?? null, fetchedAt: Date.now() };
      setItems((prev) => prev.map((p) => (p.slug.toLowerCase() === slug ? { ...p, ...patch } : p)));
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

/**
 * Loads results page by page. With `liveMs`, the first page is fetched again on
 * that interval (while the tab is visible) and items not seen before are kept
 * in `fresh` until `showFresh` puts them on top.
 */
export function useResults(req: ResultsRequest, liveMs = 0): ResultsState {
  const [items, setItems] = useState<NftItem[]>([]);
  const [meta, setMeta] = useState<Omit<SearchResponse, 'items' | 'next'> | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [fresh, setFresh] = useState<NftItem[]>([]);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const ctrl = useRef<AbortController | null>(null);
  const key = JSON.stringify(req);
  const shown = useRef<{ items: NftItem[]; fresh: NftItem[] }>({ items: [], fresh: [] });
  shown.current = { items, fresh };

  useEffect(() => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setLoading(true);
    setError(false);
    setItems([]);
    setFresh([]);
    setAdded(new Set());
    setNext(null);
    run(req, null, c.signal)
      .then((res) => {
        if (c.signal.aborted) return;
        setItems(res.items);
        setNext(res.next);
        setMeta(res);
        if (req.kind === 'lookup') void fillMissing(res.items, c.signal, setItems);
        void fillAttrs(needAttrs(req, res.items), c.signal, setItems);
      })
      .catch((e: unknown) => {
        if (!c.signal.aborted && (e as Error).name !== 'AbortError') setError(true);
      })
      .finally(() => !c.signal.aborted && setLoading(false));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const loadMore = useCallback(() => {
    if (!next || loadingMore || loading) return;
    const c = ctrl.current;
    if (!c) return;
    setLoadingMore(true);
    run(req, next, c.signal)
      .then((res) => {
        if (c.signal.aborted) return;
        const seen = new Set(shown.current.items.map(slugKey));
        const added = res.items.filter((i) => !seen.has(slugKey(i)));
        setItems((prev) => {
          const have = new Set(prev.map(slugKey));
          return [...prev, ...added.filter((i) => !have.has(slugKey(i)))];
        });
        setNext(res.next);
        setMeta((m) => ({ ...res, total: res.total ?? m?.total ?? null }));
        void fillAttrs(needAttrs(req, added), c.signal, setItems);
      })
      .catch(() => !c.signal.aborted && setError(true))
      .finally(() => !c.signal.aborted && setLoadingMore(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, loadingMore, loading, key]);

  // Live updates: poll the first page and collect what is new.
  useEffect(() => {
    if (!liveMs || loading || error) return;
    const c = ctrl.current;
    if (!c) return;
    let busy = false;
    const poll = () => {
      if (busy || document.hidden || c.signal.aborted) return;
      busy = true;
      run(req, null, c.signal)
        .then((res) => {
          if (c.signal.aborted) return;
          const seen = new Set([...shown.current.items, ...shown.current.fresh].map(slugKey));
          const novel = res.items.filter((i) => !seen.has(slugKey(i)));
          if (novel.length) setFresh((prev) => [...novel, ...prev]);
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    };
    const id = setInterval(poll, liveMs);
    const onVisible = () => !document.hidden && poll();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, liveMs, loading, error]);

  const showFresh = useCallback(() => {
    const pending = shown.current.fresh;
    if (!pending.length) return;
    setFresh([]);
    setAdded(new Set(pending.map(slugKey)));
    setItems((prev) => {
      const keys = new Set(pending.map(slugKey));
      return [...pending, ...prev.filter((i) => !keys.has(slugKey(i)))];
    });
    if (ctrl.current) void fillAttrs(needAttrs(req, pending), ctrl.current.signal, setItems);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return {
    items,
    total: meta?.total ?? null,
    totalApprox: !!meta?.totalApprox,
    mode: meta?.mode ?? null,
    notes: meta?.notes ?? [],
    coverage: meta?.coverage ?? null,
    counts: meta?.counts ?? null,
    loading,
    loadingMore,
    error,
    hasMore: !!next,
    fresh,
    added,
    showFresh,
    loadMore,
    retry: () => setAttempt((a) => a + 1),
  };
}
