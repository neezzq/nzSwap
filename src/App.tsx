import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FilterPanel } from './components/FilterPanel.tsx';
import { MoreFilters } from './components/MoreFilters.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { PasteModal } from './components/PasteModal.tsx';
import { NftModal } from './components/NftModal.tsx';
import { SortMenu } from './components/SortMenu.tsx';
import { type BackdropColors, NftCard, NftRow } from './components/NftCard.tsx';
import { IconCopy, IconGear, IconGrid, IconList, IconSliders } from './components/Icons.tsx';
import { type CatalogBackdrop, fetchAllBackdrops, fetchMeta } from './api.ts';
import { I18nContext, Rich, browserLang, makeI18n, type Key } from './i18n.tsx';
import { useSettings } from './settings.ts';
import { type Filters, emptyFilters, filtersFromUrl, filtersToUrl, toQuery } from './filters.ts';
import { type ResultsRequest, useResults } from './useResults.ts';
import type { MetaResponse, NftItem, SortKey, SortOrder, Tab } from '../shared/types.ts';

const DEFAULT_SORT: Record<Tab, [SortKey, SortOrder]> = { gifts: ['number', 'asc'], sales: ['date', 'desc'] };

type View = { kind: 'search' } | { kind: 'recent' } | { kind: 'lookup'; text: string };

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
  const [view, setView] = useState<View>({ kind: 'search' });

  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [backdrops, setBackdrops] = useState<CatalogBackdrop[]>([]);
  const [modal, setModal] = useState<null | 'more' | 'settings' | 'paste'>(null);
  const [openItem, setOpenItem] = useState<NftItem | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);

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
    if (view.kind === 'recent') return { kind: 'recent' };
    if (view.kind === 'lookup') return { kind: 'lookup', text: view.text };
    return { kind: 'search', query: toQuery(applied, { tab, sort, order }) };
  }, [view, applied, tab, sort, order]);
  const results = useResults(request);

  useEffect(() => {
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

  const giftsByName = useMemo(() => new Map((meta?.gifts ?? []).map((g) => [g.name, g])), [meta]);
  const isSales = view.kind === 'search' && (tab === 'sales' || results.mode === 'market');

  // ------------------------------------------------------------ header text
  let found: string;
  if (results.loading) found = t('found.searching');
  else if (view.kind === 'recent') found = `${t('found.recent')}${results.total ? ` · ${fmt(results.total)}` : ''}`;
  else if (view.kind === 'lookup') found = tn('found.lookup', results.total ?? 0);
  else if (results.total === 0 || (results.total == null && results.items.length === 0)) found = t('found.none');
  else if (results.total == null) found = t('found.many', { n: fmt(results.items.length) });
  else found = tn(isSales ? 'found.sales' : 'found.gifts', results.total);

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

  return (
    <I18nContext.Provider value={i18n}>
      <div className="app">
        <div className="layout">
          <div className={`left ${panelOpen ? 'open' : ''}`}>
            <header className="left-head">
              <h1>{t('app.title')}</h1>
              <button type="button" className="pill-button" onClick={() => setModal('paste')}>
                <IconCopy size={18} />
                {t('app.paste')}
              </button>
            </header>
            <FilterPanel
              filters={draft}
              gifts={meta?.gifts ?? []}
              animate={!settings.noAnimations}
              recentActive={view.kind === 'recent'}
              onChange={setDraft}
              onFind={find}
              onMore={() => setModal('more')}
              onRecent={() => {
                setView({ kind: 'recent' });
                setPanelOpen(false);
              }}
            />
          </div>

          <main className="right">
            <div className="toolbar">
              <button type="button" className="tool-button filters-toggle" onClick={() => setPanelOpen((o) => !o)}>
                <IconSliders size={18} />
              </button>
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
              <h2 className="found" aria-live="polite">
                {found}
              </h2>
              <div className="toolbar-end">
                <SortMenu
                  tab={tab}
                  sort={sort}
                  order={order}
                  disabled={view.kind !== 'search'}
                  saved={!!settings.savedSort[tab]}
                  onChange={changeSort}
                  onSave={(save) =>
                    updateSettings({ savedSort: { ...settings.savedSort, [tab]: save ? [sort, order] : undefined } })
                  }
                />
                <div className="view-toggle">
                  <button
                    type="button"
                    className={settings.view === 'grid' ? 'on' : ''}
                    aria-label={t('view.grid')}
                    onClick={() => updateSettings({ view: 'grid' })}
                  >
                    <IconGrid size={18} />
                  </button>
                  <button
                    type="button"
                    className={settings.view === 'list' ? 'on' : ''}
                    aria-label={t('view.list')}
                    onClick={() => updateSettings({ view: 'list' })}
                  >
                    <IconList size={18} />
                  </button>
                </div>
                <button type="button" className="tool-button icon-only" aria-label={t('app.settings')} onClick={() => setModal('settings')}>
                  <IconGear size={18} />
                </button>
              </div>
            </div>

            {results.notes.length > 0 && (
              <div className="notes">
                {results.notes.map((n) => (
                  <p key={n}>{noteText(n)}</p>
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
            ) : results.loading ? (
              <div className={settings.view === 'grid' ? 'grid' : 'list'}>
                {Array.from({ length: 18 }, (_, i) => (
                  <div key={i} className={settings.view === 'grid' ? 'card skeleton' : 'row skeleton'} />
                ))}
              </div>
            ) : results.items.length === 0 ? (
              <div className="empty">
                <p>{t('found.none')}</p>
              </div>
            ) : (
              <div className={settings.view === 'grid' ? 'grid' : 'list'}>
                {results.items.map((item) =>
                  settings.view === 'grid' ? (
                    <NftCard key={item.slug} item={item} colors={colors} rates={meta?.rates ?? null} showTime={isSales} onOpen={setOpenItem} />
                  ) : (
                    <NftRow key={item.slug} item={item} colors={colors} rates={meta?.rates ?? null} showTime={isSales} onOpen={setOpenItem} />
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
