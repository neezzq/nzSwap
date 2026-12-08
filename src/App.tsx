import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FilterPanel } from './components/FilterPanel.tsx';
import { MoreFilters } from './components/MoreFilters.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { PasteModal } from './components/PasteModal.tsx';
import { NftModal } from './components/NftModal.tsx';
import { SortMenu } from './components/SortMenu.tsx';
import { type BackdropColors, NftCard, NftRow } from './components/NftCard.tsx';
import { FeedCard, FeedHead } from './components/UpgradesFeed.tsx';
import { IconArrowUp, IconClose, IconCopy, IconGear, IconGrid, IconList, IconSliders, IconTag, IconUpgrade } from './components/Icons.tsx';
import { type CatalogBackdrop, fetchAllBackdrops, fetchMeta } from './api.ts';
import { I18nContext, Rich, browserLang, makeI18n, type Key } from './i18n.tsx';
import { useSettings } from './settings.ts';
import { type Filters, countExtra, emptyFilters, filtersFromUrl, filtersToUrl, toQuery } from './filters.ts';
import { type ResultsRequest, useResults } from './useResults.ts';
import { useMedia } from './useMedia.ts';
import type { MetaResponse, NftItem, RecentFilters, SortKey, SortOrder, Tab } from '../shared/types.ts';

const DEFAULT_SORT: Record<Tab, [SortKey, SortOrder]> = { gifts: ['number', 'asc'], sales: ['date', 'desc'] };

type View = { kind: 'search' } | { kind: 'recent' } | { kind: 'lookup'; text: string };

/** How often the "just listed" and "just upgraded" feeds check for new items. */
const LIVE_LISTED_MS = 15_000;
const LIVE_RECENT_MS = 30_000;

export default function App() {
  const [settings, updateSettings] = useSettings();
  const i18n = useMemo(() => makeI18n(settings.lang ?? browserLang()), [settings.lang]);
  const { t, tn, fmt } = i18n;

  useEffect(() => {
    document.documentElement.lang = i18n.lang;
    document.title = `${t('app.title')} — nzSwap`;
  }, [i18n, t]);

  // ------------------------------------------------------------ initial state (URL or defaults)
  const fromUrl = useRef(filtersFromUrl()).current;
  const initialTab: Tab = fromUrl?.tab === 'sales' ? 'sales' : 'gifts';
  const sortFor = (tab: Tab): [SortKey, SortOrder] => settings.savedSort[tab] ?? DEFAULT_SORT[tab];
  const [tab, setTab] = useState<Tab>(initialTab);
  const [[sort, order], setSortState] = useState<[SortKey, SortOrder]>(() =>
    fromUrl?.sort ? [fromUrl.sort as SortKey, (fromUrl.order as SortOrder) ?? 'asc'] : sortFor(initialTab),
  );
  const [draft, setDraft] = useState<Filters>(fromUrl?.filters ?? emptyFilters);
  const [applied, setApplied] = useState<Filters>(fromUrl?.filters ?? emptyFilters);
  const [view, setView] = useState<View>(() => (new URLSearchParams(location.search).get('view') === 'recent' ? { kind: 'recent' } : { kind: 'search' }));
  const [feedFilters, setFeedFilters] = useState<RecentFilters>({});

  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [backdrops, setBackdrops] = useState<CatalogBackdrop[]>([]);
  const [modal, setModal] = useState<null | 'more' | 'settings' | 'paste'>(null);
  const [openItem, setOpenItem] = useState<NftItem | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const mobile = useMedia('(max-width: 980px)');

  useEffect(() => {
    let live = true;
    const load = () => fetchMeta().then((m) => live && setMeta(m)).catch(() => {});
    void load();
    const id = setInterval(load, 60_000);
    fetchAllBackdrops().then((b) => live && setBackdrops(b)).catch(() => {});
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);

  const colors: BackdropColors & Map<string, CatalogBackdrop['hex']> = useMemo(
    () => new Map(backdrops.map((b) => [b.name, b.hex])),
    [backdrops],
  );

  // ------------------------------------------------------------ results
  const request: ResultsRequest = useMemo(() => {
    if (view.kind === 'recent') return { kind: 'recent', filters: feedFilters };
    if (view.kind === 'lookup') return { kind: 'lookup', text: view.text };
    return { kind: 'search', query: toQuery(applied, { tab, sort, order }) };
  }, [view, applied, tab, sort, order, feedFilters]);
  // "Just listed": the sales tab, newest first (with any filters applied).
  const listedView = view.kind === 'search' && tab === 'sales' && sort === 'date' && order === 'desc';
  const results = useResults(request, listedView ? LIVE_LISTED_MS : view.kind === 'recent' ? LIVE_RECENT_MS : 0);

  // New items go straight on top while the list is scrolled to the top;
  // further down, a button offers them instead of shifting the page.
  const { fresh, showFresh } = results;
  useEffect(() => {
    if (fresh.length && window.scrollY < 160) showFresh();
  }, [fresh, showFresh]);

  useEffect(() => {
    if (view.kind === 'recent') history.replaceState(null, '', '?view=recent');
    if (view.kind !== 'search') return;
    history.replaceState(null, '', filtersToUrl(applied, tab, sort, order));
  }, [applied, tab, sort, order, view.kind]);

  const sentinel = useRef<HTMLDivElement>(null);
  const loadMore = results.loadMore;
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMore(), { rootMargin: '800px' });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, results.items.length]);

  // ------------------------------------------------------------ actions
  const find = useCallback(() => {
    setApplied(draft);
    setView({ kind: 'search' });
    setPanelOpen(false);
  }, [draft]);

  const switchTab = (next: Tab) => {
    if (next === tab && view.kind === 'search') return;
    setTab(next);
    setSortState(sortFor(next));
    setView({ kind: 'search' });
  };

  const changeSort = (s: SortKey, o: SortOrder) => {
    setSortState([s, o]);
    if (settings.savedSort[tab]) updateSettings({ savedSort: { ...settings.savedSort, [tab]: [s, o] } });
    if (view.kind !== 'search') setView({ kind: 'search' });
  };

  const showListed = () => {
    setTab('sales');
    setSortState(['date', 'desc']);
    setView({ kind: 'search' });
    setPanelOpen(false);
    window.scrollTo({ top: 0 });
  };

  const showRecent = () => {
    setView({ kind: 'recent' });
    setPanelOpen(false);
    window.scrollTo({ top: 0 });
  };

  // The filters sheet on phones: no page scroll behind it, Escape closes it.
  useEffect(() => {
    if (!mobile) setPanelOpen(false);
  }, [mobile]);
  useEffect(() => {
    if (!panelOpen || !mobile) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !modal && setPanelOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [panelOpen, mobile, modal]);

  const giftsByName = useMemo(() => new Map((meta?.gifts ?? []).map((g) => [g.name, g])), [meta]);
  const isSales = view.kind === 'search' && (tab === 'sales' || results.mode === 'market');
  const isFeed = view.kind === 'recent';
  const activeFilters =
    [applied.gift, applied.model, applied.backdrop, applied.symbol, applied.num.trim()].filter(Boolean).length +
    countExtra(applied.extra);

  // Re-render listing times ("2 min ago") every half minute.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!isSales && !isFeed) return;
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, [isSales, isFeed]);

  // ------------------------------------------------------------ header text
  let found: string;
  if (results.loading) found = t('found.searching');
  else if (view.kind === 'recent') found = `${t('found.recent')}${results.total ? ` · ${fmt(results.total)}` : ''}`;
  else if (view.kind === 'lookup') found = tn('found.lookup', results.total ?? 0);
  else if (results.total === 0 || (results.total == null && results.items.length === 0)) found = t('found.none');
  else if (results.total == null) found = t('found.many', { n: fmt(results.items.length) });
  else found = tn(isSales ? 'found.sales' : 'found.gifts', results.total);

  // Notes the user closed stay hidden for this visit.
  const [hiddenNotes, setHiddenNotes] = useState<string[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem('nzswap.hiddenNotes') ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  const hideNote = (key: string) => {
    const next = [...hiddenNotes, key];
    setHiddenNotes(next);
    try {
      sessionStorage.setItem('nzswap.hiddenNotes', JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  const notes = results.notes.filter((n) => !hiddenNotes.includes(n));

  const noteText = (key: string) => {
    if (key === 'note.indexPartial' && results.coverage) {
      const { indexed, total } = results.coverage;
      const pct = total ? (indexed / total) * 100 : 0;
      return t('note.indexPartial', {
        indexed: fmt(indexed),
        total: fmt(total),
        pct: `${fmt(pct, pct < 1 ? 2 : 1)}%`,
      });
    }
    return t(key as Key);
  };

  const sortMenu = (
    <SortMenu
      tab={tab}
      sort={sort}
      order={order}
      disabled={view.kind !== 'search'}
      saved={!!settings.savedSort[tab]}
      onChange={changeSort}
      onSave={(save) => updateSettings({ savedSort: { ...settings.savedSort, [tab]: save ? [sort, order] : undefined } })}
    />
  );

  const viewToggle = (
    <div className="view-toggle">
      <button type="button" className={settings.view === 'grid' ? 'on' : ''} aria-label={t('view.grid')} onClick={() => updateSettings({ view: 'grid' })}>
        <IconGrid size={18} />
      </button>
      <button type="button" className={settings.view === 'list' ? 'on' : ''} aria-label={t('view.list')} onClick={() => updateSettings({ view: 'list' })}>
        <IconList size={18} />
      </button>
    </div>
  );

  return (
    <I18nContext.Provider value={i18n}>
      <div className="app">
        {mobile && (
          <header className="topbar">
            <span className="brand">{t('app.title')}</span>
            <button type="button" className="pill-button" onClick={() => setModal('paste')}>
              <IconCopy size={17} />
              {t('app.pasteShort')}
            </button>
            <button type="button" className="tool-button icon-only" aria-label={t('app.settings')} onClick={() => setModal('settings')}>
              <IconGear size={18} />
            </button>
          </header>
        )}
        <div className="layout">
          <div className={`left ${panelOpen ? 'open' : ''}`} inert={mobile && !panelOpen}>
            {mobile ? (
              <header className="left-head drawer-head">
                <h2>{t('app.filters')}</h2>
                <button type="button" className="tool-button icon-only" aria-label={t('app.close')} onClick={() => setPanelOpen(false)}>
                  <IconClose size={20} />
                </button>
              </header>
            ) : (
              <header className="left-head">
                <h1>{t('app.title')}</h1>
                <button type="button" className="pill-button" onClick={() => setModal('paste')}>
                  <IconCopy size={18} />
                  {t('app.paste')}
                </button>
              </header>
            )}
            <FilterPanel
              filters={draft}
              gifts={meta?.gifts ?? []}
              animate={!settings.noAnimations}
              recentActive={view.kind === 'recent'}
              listedActive={listedView}
              onChange={setDraft}
              onFind={find}
              onMore={() => setModal('more')}
              onRecent={showRecent}
              onListed={showListed}
            />
          </div>

          <main className="right">
            <div className="toolbar">
              <div className="tabs" role="tablist">
                {(['gifts', 'sales'] as Tab[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={view.kind === 'search' && tab === k}
                    className={view.kind === 'search' && tab === k ? 'on' : ''}
                    onClick={() => switchTab(k)}
                  >
                    {t(`tabs.${k}` as Key)}
                  </button>
                ))}
              </div>
              {!mobile && (
                <>
                  <h2 className="found" aria-live="polite">
                    {isFeed ? '' : found}
                  </h2>
                  <div className="toolbar-end">
                    {!isFeed && sortMenu}
                    {!isFeed && viewToggle}
                    <button type="button" className="tool-button icon-only" aria-label={t('app.settings')} onClick={() => setModal('settings')}>
                      <IconGear size={18} />
                    </button>
                  </div>
                </>
              )}
              <div className="quick">
                {mobile && !isFeed && (
                  <button type="button" className={`chip ${activeFilters ? 'on' : ''}`} onClick={() => setPanelOpen(true)}>
                    <IconSliders size={16} />
                    {t('app.filters')}
                    {activeFilters > 0 && <span className="count-badge">{activeFilters}</span>}
                  </button>
                )}
                <button type="button" className={`chip ${listedView ? 'on' : ''}`} aria-pressed={listedView} onClick={showListed}>
                  <IconTag size={16} />
                  {t('presets.listed')}
                  {listedView && <span className="live-dot" title={t('live.on')} />}
                </button>
                <button type="button" className={`chip ${view.kind === 'recent' ? 'on' : ''}`} aria-pressed={view.kind === 'recent'} onClick={showRecent}>
                  <IconUpgrade size={16} />
                  {t('presets.recent')}
                  {view.kind === 'recent' && <span className="live-dot" title={t('live.on')} />}
                </button>
              </div>
            </div>

            {isFeed && (
              <FeedHead
                filters={feedFilters}
                counts={results.counts}
                backdrops={backdrops}
                compact={mobile}
                onChange={(f) => {
                  setFeedFilters(f);
                  window.scrollTo({ top: 0 });
                }}
              />
            )}

            {mobile && !isFeed && (
              <div className="results-head">
                <h2 className="found" aria-live="polite">
                  {found}
                </h2>
                {sortMenu}
                {viewToggle}
              </div>
            )}

            {fresh.length > 0 && (
              <div className="fresh-wrap">
                <button
                  type="button"
                  className="fresh-pill"
                  onClick={() => {
                    showFresh();
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                >
                  <IconArrowUp size={16} />
                  {tn(view.kind === 'recent' ? 'live.newGifts' : 'live.newListings', fresh.length)}
                </button>
              </div>
            )}

            {notes.length > 0 && (
              <div className="notes">
                {notes.map((n) => (
                  <p key={n}>
                    <span>{noteText(n)}</span>
                    <button type="button" className="note-close" aria-label={t('app.hideNote')} onClick={() => hideNote(n)}>
                      <IconClose size={14} />
                    </button>
                  </p>
                ))}
              </div>
            )}

            {results.error && results.items.length === 0 ? (
              <div className="empty">
                <p>{t('error.load')}</p>
                <button type="button" className="btn btn-ghost" onClick={results.retry}>
                  {t('error.retry')}
                </button>
              </div>
            ) : isFeed && results.loading ? (
              <div className="feed-grid">
                {Array.from({ length: 12 }, (_, i) => (
                  <div key={i} className="feed-card skeleton" />
                ))}
              </div>
            ) : isFeed && results.items.length > 0 ? (
              <div className="feed-grid">
                {results.items.map((item) => (
                  <FeedCard
                    key={item.slug}
                    item={item}
                    colors={colors}
                    highlight={results.added.has(item.slug.toLowerCase())}
                    tick={tick}
                    onOpen={setOpenItem}
                  />
                ))}
              </div>
            ) : results.loading ? (
              <div className={settings.view === 'grid' ? 'grid' : 'list'}>
                {Array.from({ length: 18 }, (_, i) => (
                  <div key={i} className={settings.view === 'grid' ? 'card skeleton' : 'row skeleton'} />
                ))}
              </div>
            ) : results.items.length === 0 ? (
              <div className="empty">
                <p>{t(isFeed && (feedFilters.model || feedFilters.backdrop || feedFilters.symbol) ? 'feed.empty' : 'found.none')}</p>
              </div>
            ) : (
              <div className={settings.view === 'grid' ? 'grid' : 'list'}>
                {results.items.map((item) =>
                  settings.view === 'grid' ? (
                    <NftCard
                      key={item.slug}
                      item={item}
                      colors={colors}
                      rates={meta?.rates ?? null}
                      showTime={isSales}
                      highlight={results.added.has(item.slug.toLowerCase())}
                      tick={isSales ? tick : 0}
                      onOpen={setOpenItem}
                    />
                  ) : (
                    <NftRow
                      key={item.slug}
                      item={item}
                      colors={colors}
                      rates={meta?.rates ?? null}
                      showTime={isSales}
                      highlight={results.added.has(item.slug.toLowerCase())}
                      tick={isSales ? tick : 0}
                      onOpen={setOpenItem}
                    />
                  ),
                )}
              </div>
            )}
            <div ref={sentinel} className="sentinel">
              {results.loadingMore && <span className="muted">{t('more.loading')}</span>}
              {results.error && results.items.length > 0 && (
                <button type="button" className="btn btn-ghost" onClick={results.loadMore}>
                  {t('error.retry')}
                </button>
              )}
            </div>
          </main>
        </div>

        <footer className="footer">
          <p>
            <Rich
              text={t('footer.thanks')}
              parts={{
                link: (
                  <a href="https://t.me/GiftChanges" target="_blank" rel="noreferrer">
                    @GiftChanges
                  </a>
                ),
              }}
            />{' '}
            <Rich
              text={t('footer.credits')}
              parts={{
                changes: (
                  <a href="https://api.changes.tg" target="_blank" rel="noreferrer">
                    api.changes.tg
                  </a>
                ),
              }}
            />
          </p>
          <p className="muted">{t('footer.disclaimer')}</p>
        </footer>

        {modal === 'more' && (
          <MoreFilters
            value={draft.extra}
            rates={meta?.rates ?? null}
            available={meta?.markets.filter((m) => m.available).map((m) => m.id)}
            onApply={(extra) => {
              const next = { ...draft, extra };
              setDraft(next);
              setApplied(next);
              setView({ kind: 'search' });
            }}
            onClose={() => setModal(null)}
          />
        )}
        {modal === 'settings' && <SettingsModal settings={settings} onChange={updateSettings} onClose={() => setModal(null)} />}
        {modal === 'paste' && (
          <PasteModal
            initial={view.kind === 'lookup' ? view.text : ''}
            onShow={(text) => {
              setView({ kind: 'lookup', text });
              setModal(null);
            }}
            onClose={() => setModal(null)}
          />
        )}
        {openItem && (
          <NftModal
            item={openItem}
            gift={giftsByName.get(openItem.gift)}
            colors={colors}
            rates={meta?.rates ?? null}
            animate={!settings.noAnimations}
            onClose={() => setOpenItem(null)}
          />
        )}
      </div>
    </I18nContext.Provider>
  );
}
