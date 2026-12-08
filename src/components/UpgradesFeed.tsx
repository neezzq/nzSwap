// "New upgrades": the live feed of gifts upgraded or crafted just now.

import { memo, useEffect, useMemo, useState } from 'react';
import { Select, type Option } from './Select.tsx';
import { IconSliders } from './Icons.tsx';
import { type CatalogBackdrop, type GiftDetail, fetchGiftDetail, img } from '../api.ts';
import { useI18n } from '../i18n.tsx';
import type { BackdropColors } from './NftCard.tsx';
import type { NftItem, RecentFilters } from '../../shared/types.ts';

const pct = (r: number | null | undefined) => (r == null ? undefined : `${r}%`);

/** "just now", "5 min ago"; an estimate gets "≈". */
export function seenText(item: NftItem, t: ReturnType<typeof useI18n>['t']): string {
  if (!item.seenAt) return '';
  const s = Math.max(0, (Date.now() - item.seenAt) / 1000);
  if (s < 60) return t('feed.justNow');
  const text =
    s < 3600
      ? t('feed.min', { n: Math.floor(s / 60) })
      : s < 86400
        ? t('feed.hour', { n: Math.floor(s / 3600) })
        : t('feed.day', { n: Math.floor(s / 86400) });
  return item.seenApprox ? t('feed.approx', { t: text }) : text;
}

interface HeadProps {
  filters: RecentFilters;
  counts: Record<string, number> | null;
  backdrops: CatalogBackdrop[];
  /** The selects start folded on phones. */
  compact: boolean;
  onChange: (f: RecentFilters) => void;
}

export function FeedHead({ filters, counts, backdrops, compact, onChange }: HeadProps) {
  const { t, fmt } = useI18n();
  const [open, setOpen] = useState(!compact);
  const [detail, setDetail] = useState<GiftDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => setOpen(!compact), [compact]);

  useEffect(() => {
    setDetail(null);
    if (!filters.gift) return;
    let live = true;
    setLoadingDetail(true);
    fetchGiftDetail(filters.gift)
      .then((d) => live && setDetail(d))
      .catch(() => {})
      .finally(() => live && setLoadingDetail(false));
    return () => {
      live = false;
    };
  }, [filters.gift]);

  const gifts = useMemo(() => Object.entries(counts ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), [counts]);
  const total = gifts.reduce((s, [, n]) => s + n, 0);
  const active = [filters.model, filters.backdrop, filters.symbol].filter(Boolean).length;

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
  const backdropList = detail?.backdrops ?? backdrops;
  const backdropOptions = useMemo<Option[]>(
    () =>
      backdropList.map((b) => ({
        value: b.name,
        label: b.name,
        icon: <span className="dot" style={{ background: `radial-gradient(circle at 50% 45%, ${b.hex.centerColor}, ${b.hex.edgeColor})` }} />,
        hint: pct(b.rarity),
      })),
    [backdropList],
  );
  const symbolOptions = useMemo<Option[]>(
    () =>
      detail && filters.gift
        ? detail.symbols.map((s) => {
            const url = `url("${img.symbol(filters.gift!, s.name, 64)}")`;
            return {
              value: s.name,
              label: s.name,
              icon: <span className="sym-icon" style={{ maskImage: url, WebkitMaskImage: url }} />,
              hint: pct(s.rarity),
            };
          })
        : [],
    [detail, filters.gift],
  );

  const pickGift = (gift: string | undefined) => onChange({ gift, backdrop: filters.backdrop });

  return (
    <section className="feed-head" aria-labelledby="feed-title">
      <div className="feed-title">
        <h1 id="feed-title">{t('feed.title')}</h1>
        <span className="live-badge">
          <span className="live-dot" aria-hidden="true" />
          {t('feed.live')}
        </span>
      </div>
      <p className="feed-sub">{t('feed.subtitle')}</p>

      <div className="feed-chips" role="group" aria-label={t('feed.gifts')}>
        <button type="button" className={`fchip ${open ? 'on-soft' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <IconSliders size={16} />
          {t('app.filters')}
          {active > 0 && <span className="count-badge">{active}</span>}
        </button>
        <button type="button" className={`fchip ${!filters.gift ? 'on' : ''}`} aria-pressed={!filters.gift} onClick={() => pickGift(undefined)}>
          {t('feed.allGifts')}
          {total > 0 && <span className="fchip-count">{fmt(total)}</span>}
        </button>
        {gifts.map(([name, n]) => (
          <button
            key={name}
            type="button"
            className={`fchip ${filters.gift === name ? 'on' : ''}`}
            aria-pressed={filters.gift === name}
            onClick={() => pickGift(filters.gift === name ? undefined : name)}
          >
            <img src={img.original(name, 64)} alt="" loading="lazy" />
            {name}
            <span className="fchip-count">{fmt(n)}</span>
          </button>
        ))}
      </div>

      {open && (
        <div className="feed-filters">
          <div className="field">
            <label htmlFor="feed-model">{t('filters.model')}</label>
            <Select
              id="feed-model"
              value={filters.model ?? null}
              options={modelOptions}
              allLabel={t('filters.allModels')}
              disabled={!filters.gift}
              disabledText={t('filters.pickGiftFirst')}
              loading={loadingDetail}
              onChange={(v) => onChange({ ...filters, model: v ?? undefined })}
            />
          </div>
          <div className="field">
            <label htmlFor="feed-backdrop">{t('filters.backdrop')}</label>
            <Select
              id="feed-backdrop"
              value={filters.backdrop ?? null}
              options={backdropOptions}
              allLabel={t('filters.allBackdrops')}
              loading={!backdropList.length}
              onChange={(v) => onChange({ ...filters, backdrop: v ?? undefined })}
            />
          </div>
          <div className="field">
            <label htmlFor="feed-symbol">{t('feed.symbol')}</label>
            <Select
              id="feed-symbol"
              value={filters.symbol ?? null}
              options={symbolOptions}
              allLabel={t('feed.allSymbols')}
              disabled={!filters.gift}
              disabledText={t('filters.pickGiftFirst')}
              loading={loadingDetail}
              onChange={(v) => onChange({ ...filters, symbol: v ?? undefined })}
            />
          </div>
        </div>
      )}
    </section>
  );
}

interface CardProps {
  item: NftItem;
  colors: BackdropColors;
  highlight?: boolean;
  /** Changes every half minute so "2 min ago" stays current. */
  tick?: number;
  onOpen: (item: NftItem) => void;
}

export const FeedCard = memo(function FeedCard({ item, colors, highlight, onOpen }: CardProps) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const c = item.backdrop ? colors.get(item.backdrop.name) : undefined;
  const model = item.model;
  return (
    <button type="button" className={highlight ? 'feed-card fresh' : 'feed-card'} onClick={() => onOpen(item)} aria-label={`${item.gift} #${item.num}`}>
      <span className="feed-art" style={c ? { background: `radial-gradient(circle at 50% 45%, ${c.centerColor}, ${c.edgeColor})` } : undefined}>
        {!failed ? (
          <img src={img.nft(item.slug, 'medium')} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />
        ) : (
          <span className="card-fallback">
            <img src={img.original(item.gift, 128)} alt="" loading="lazy" />
          </span>
        )}
        <span className="feed-pill start">{t(item.crafted ? 'feed.crafted' : 'feed.upgraded')}</span>
        <span className="feed-pill end">#{item.num}</span>
      </span>
      <span className="feed-info">
        <span className="feed-name">{item.gift}</span>
        <span className={model ? 'feed-model' : 'feed-model muted'} title={model ? `${model.name}${model.rarity != null ? ` ${model.rarity}%` : ''}` : undefined}>
          {model ? (
            <>
              {model.name}
              {model.rarity != null && <span className="feed-rarity"> {model.rarity}%</span>}
            </>
          ) : item.fetchedAt ? (
            t('feed.unknown')
          ) : (
            t('feed.reading')
          )}
        </span>
        <time className="feed-time">{seenText(item, t)}</time>
      </span>
    </button>
  );
});
