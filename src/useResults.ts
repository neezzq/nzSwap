import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNft, fetchRecent, lookup, search } from './api.ts';
import type { Coverage, NftItem, SearchMode, SearchQuery, SearchResponse } from '../shared/types.ts';

export type ResultsRequest =
  | { kind: 'search'; query: SearchQuery }
  | { kind: 'recent' }
  | { kind: 'lookup'; text: string };

export interface ResultsState {
  items: NftItem[];
  total: number | null;
  totalApprox: boolean;
  mode: SearchMode | null;
  notes: string[];
  coverage: Coverage | null;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

function run(req: ResultsRequest, cursor: string | null, signal: AbortSignal): Promise<SearchResponse> {
  if (req.kind === 'recent') return fetchRecent(cursor, signal);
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

export function useResults(req: ResultsRequest): ResultsState {
  const [items, setItems] = useState<NftItem[]>([]);
  const [meta, setMeta] = useState<Omit<SearchResponse, 'items' | 'next'> | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ctrl = useRef<AbortController | null>(null);
  const key = JSON.stringify(req);

  useEffect(() => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setLoading(true);
    setError(false);
    setItems([]);
    setNext(null);
    run(req, null, c.signal)
      .then((res) => {
        if (c.signal.aborted) return;
        setItems(res.items);
        setNext(res.next);
        setMeta(res);
        if (req.kind === 'lookup') void fillMissing(res.items, c.signal, setItems);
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
        setItems((prev) => {
          const seen = new Set(prev.map((i) => i.slug.toLowerCase()));
          return [...prev, ...res.items.filter((i) => !seen.has(i.slug.toLowerCase()))];
        });
        setNext(res.next);
        setMeta((m) => ({ ...res, total: res.total ?? m?.total ?? null }));
      })
      .catch(() => !c.signal.aborted && setError(true))
      .finally(() => !c.signal.aborted && setLoadingMore(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, loadingMore, loading, key]);

  return {
    items,
    total: meta?.total ?? null,
    totalApprox: !!meta?.totalApprox,
    mode: meta?.mode ?? null,
    notes: meta?.notes ?? [],
    coverage: meta?.coverage ?? null,
    loading,
    loadingMore,
    error,
    hasMore: !!next,
    loadMore,
    retry: () => setAttempt((a) => a + 1),
  };
}
