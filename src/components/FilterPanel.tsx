import { useEffect, useMemo, useState } from 'react';
import { Select, type Option } from './Select.tsx';
import { Scene } from './Scene.tsx';
import { IconChevronRight, IconSearch, IconSliders, IconTag, IconUpgrade } from './Icons.tsx';
import { type CatalogBackdrop, type GiftDetail, fetchAllBackdrops, fetchGiftDetail, img } from '../api.ts';
import { Rich, useI18n } from '../i18n.tsx';
import { type Filters, countExtra } from '../filters.ts';
import type { GiftMeta } from '../../shared/types.ts';

interface Props {
  filters: Filters;
  gifts: GiftMeta[];
  animate: boolean;
  recentActive: boolean;
  listedActive: boolean;
  onChange: (f: Filters) => void;
  onFind: () => void;
  onMore: () => void;
  onRecent: () => void;
  onListed: () => void;
}

const pct = (r: number | undefined | null) => (r == null ? undefined : `${r}%`);

function BackdropDot({ b }: { b: CatalogBackdrop }) {
  return <span className="dot" style={{ background: `radial-gradient(circle at 50% 45%, ${b.hex.centerColor}, ${b.hex.edgeColor})` }} />;
}

export function FilterPanel({ filters, gifts, animate, recentActive, listedActive, onChange, onFind, onMore, onRecent, onListed }: Props) {
  const { t, fmt } = useI18n();
  const [detail, setDetail] = useState<GiftDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [allBackdrops, setAllBackdrops] = useState<CatalogBackdrop[]>([]);

  useEffect(() => {
    fetchAllBackdrops().then(setAllBackdrops).catch(() => {});
  }, []);

  useEffect(() => {
    setDetail(null);
    if (!filters.gift) return;
    let live = true;
    setDetailLoading(true);
    fetchGiftDetail(filters.gift)
      .then((d) => live && setDetail(d))
      .catch(() => {})
      .finally(() => live && setDetailLoading(false));
    return () => {
      live = false;
    };
  }, [filters.gift]);

  const giftOptions = useMemo<Option[]>(
    () =>
      [...gifts]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((g) => ({
          value: g.name,
          label: g.name,
          icon: <img src={img.original(g.name, 64)} alt="" loading="lazy" />,
          hint: g.issued ? fmt(g.issued) : undefined,
        })),
    [gifts, fmt],
  );

  const modelOptions = useMemo<Option[]>(
    () =>
      detail && filters.gift
        ? detail.models.map((m) => ({
            value: m.name,
            label: m.name,
            icon: <img src={img.model(filters.gift!, m.name, 64)} alt="" loading="lazy" />,
            hint: m.crafted ? (m.rarityTier ?? t('nft.crafted')) : pct(m.rarity),
          }))
        : [],
    [detail, filters.gift, t],
  );

  const backdropList = detail?.backdrops ?? allBackdrops;
  const backdropOptions = useMemo<Option[]>(
    () => backdropList.map((b) => ({ value: b.name, label: b.name, icon: <BackdropDot b={b} />, hint: pct(b.rarity) })),
    [backdropList],
  );

  const symbolOptions = useMemo<Option[]>(
    () =>
      detail && filters.gift
        ? detail.symbols.map((s) => ({
            value: s.name,
            label: s.name,
            icon: <span className="sym-icon" style={{ maskImage: `url("${img.symbol(filters.gift!, s.name, 64)}")`, WebkitMaskImage: `url("${img.symbol(filters.gift!, s.name, 64)}")` }} />,
            hint: pct(s.rarity),
          }))
        : [],
    [detail, filters.gift],
  );

  const backdrop = backdropList.find((b) => b.name === filters.backdrop) ?? allBackdrops.find((b) => b.name === filters.backdrop);
  const model = detail?.models.find((m) => m.name === filters.model);
  const symbol = detail?.symbols.find((s) => s.name === filters.symbol);
  const hasPreview = !!(filters.gift || filters.backdrop);
  const extraCount = countExtra(filters.extra);

  const subtitle = [
    model && `${model.name}${model.rarity ? ` ${model.rarity}%` : ''}`,
    backdrop && `${backdrop.name}${backdrop.rarity ? ` ${backdrop.rarity}%` : ''}`,
    symbol && `${symbol.name} ${symbol.rarity}%`,
  ]
    .filter(Boolean)
    .join(' · ');

  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });

  return (
    <aside className="panel">
      <div className="preview-card">
        {hasPreview ? (
          <Scene
            gift={filters.gift ?? undefined}
            model={filters.model ?? undefined}
            symbol={filters.symbol ?? undefined}
            colors={backdrop?.hex}
            title={filters.gift ?? backdrop?.name}
            subtitle={subtitle || undefined}
            animate={animate}
          />
        ) : (
          <div className="preview-empty">
            <IconSliders size={44} />
            <h3>{t('preview.emptyTitle')}</h3>
            <p>{t('preview.emptyText')}</p>
          </div>
        )}
        <p className="preview-thanks">
          <Rich
            text={t('preview.thanks')}
            parts={{
              link: (
                <a href="https://t.me/GiftChanges" target="_blank" rel="noreferrer">
                  @GiftChanges
                </a>
              ),
              api: (
                <a href="https://api.changes.tg" target="_blank" rel="noreferrer">
                  API
                </a>
              ),
            }}
          />
        </p>
      </div>

      <form
        className="filter-grid"
        onSubmit={(e) => {
          e.preventDefault();
          onFind();
        }}
      >
        <div className="field">
          <label htmlFor="f-gift">{t('filters.gift')}</label>
          <Select
            id="f-gift"
            value={filters.gift}
            options={giftOptions}
            allLabel={t('filters.allGifts')}
            loading={!gifts.length}
            onChange={(v) => set({ gift: v, model: null, symbol: null })}
          />
        </div>
        <div className="field">
          <label htmlFor="f-model">{t('filters.model')}</label>
          <Select
            id="f-model"
            value={filters.model}
            options={modelOptions}
            allLabel={t('filters.allModels')}
            disabled={!filters.gift}
            disabledText={t('filters.pickGiftFirst')}
            loading={detailLoading}
            onChange={(v) => set({ model: v })}
          />
        </div>
        <div className="field">
          <label htmlFor="f-backdrop">{t('filters.backdrop')}</label>
          <Select
            id="f-backdrop"
            value={filters.backdrop}
            options={backdropOptions}
            allLabel={t('filters.allBackdrops')}
            loading={!backdropList.length}
            onChange={(v) => set({ backdrop: v })}
          />
        </div>
        <div className="field">
          <label htmlFor="f-symbol">{t('filters.symbol')}</label>
          <Select
            id="f-symbol"
            value={filters.symbol}
            options={symbolOptions}
            allLabel={t('filters.allSymbols')}
            disabled={!filters.gift}
            disabledText={t('filters.pickGiftFirst')}
            loading={detailLoading}
            onChange={(v) => set({ symbol: v })}
          />
        </div>
        <div className="field">
          <label htmlFor="f-num">{t('filters.number')}</label>
          <input
            id="f-num"
            className="input"
            inputMode="numeric"
            autoComplete="off"
            placeholder={t('filters.numberPlaceholder')}
            value={filters.num}
            onChange={(e) => set({ num: e.target.value.replace(/[^\d\s\-–#]/g, '') })}
          />
        </div>
        <div className="field field-end">
          <button type="button" className="btn btn-ghost" onClick={onMore}>
            <IconSliders size={20} className="accent" />
            {t('filters.more')}
            {extraCount > 0 && <span className="count-badge">{extraCount}</span>}
          </button>
        </div>
        <button type="submit" className="btn btn-primary btn-block find">
          <IconSearch size={20} />
          {t('filters.find')}
        </button>
      </form>

      <div className="presets">
        <div className="presets-title">{t('presets.title')}</div>
        <button type="button" className={`preset ${listedActive ? 'active' : ''}`} onClick={onListed}>
          <IconTag size={22} className="accent" />
          <span>
            <strong>{t('presets.listed')}</strong>
            <small>{t('presets.listedHint')}</small>
          </span>
          <IconChevronRight size={18} />
        </button>
        <button type="button" className={`preset ${recentActive ? 'active' : ''}`} onClick={onRecent}>
          <IconUpgrade size={22} className="accent" />
          <span>
            <strong>{t('presets.recent')}</strong>
            <small>{t('presets.recentHint')}</small>
          </span>
          <IconChevronRight size={18} />
        </button>
      </div>
    </aside>
  );
}
