import { memo, useState } from 'react';
import { img } from '../api.ts';
import { MarketIcon, TonIcon } from './Icons.tsx';
import { useI18n } from '../i18n.tsx';
import type { NftItem, Rates } from '../../shared/types.ts';

export type BackdropColors = Map<string, { centerColor: string; edgeColor: string; textColor: string }>;

export function timeAgo(iso: string, t: ReturnType<typeof useI18n>['t']): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return t('time.now');
  if (s < 3600) return t('time.min', { n: Math.floor(s / 60) });
  if (s < 86400) return t('time.hour', { n: Math.floor(s / 3600) });
  return t('time.day', { n: Math.floor(s / 86400) });
}

export function PricePill({ item, rates, compact }: { item: NftItem; rates: Rates | null; compact?: boolean }) {
  const { fmt } = useI18n();
  const l = item.listing;
  if (!l) return null;
  const usd = rates?.tonUsd ? l.priceTon * rates.tonUsd : null;
  return (
    <span className="price-pill">
      <MarketIcon market={l.market} size={compact ? 14 : 16} />
      <TonIcon size={13} />
      <b>{fmt(l.priceTon, l.priceTon < 100 ? 2 : 0)}</b>
      {usd != null && !compact && <span className="usd">· ${fmt(usd, usd < 100 ? 2 : 0)}</span>}
    </span>
  );
}

interface Props {
  item: NftItem;
  colors: BackdropColors;
  rates: Rates | null;
  showTime: boolean;
  /** Just added by a live update. */
  highlight?: boolean;
  /** Changes every half minute so "2 min ago" stays current. */
  tick?: number;
  onOpen: (item: NftItem) => void;
}

export const NftCard = memo(function NftCard({ item, colors, rates, showTime, highlight, onOpen }: Props) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const c = item.backdrop ? colors.get(item.backdrop.name) : undefined;
  const title = `${item.gift} #${item.num}`;
  return (
    <button
      type="button"
      className={highlight ? 'card fresh' : 'card'}
      style={c ? { background: `radial-gradient(circle at 50% 45%, ${c.centerColor}, ${c.edgeColor})` } : undefined}
      onClick={() => onOpen(item)}
      title={title}
      aria-label={title}
    >
      {!failed ? (
        <img src={img.nft(item.slug, 'medium')} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <span className="card-fallback">
          <img src={img.original(item.gift, 128)} alt="" loading="lazy" />
        </span>
      )}
      <span className="ribbon" style={c ? { ['--rb' as string]: c.edgeColor } : undefined}>
        <span>#{item.num}</span>
      </span>
      {showTime && item.listing?.listedAt && <span className="time-pill">{timeAgo(item.listing.listedAt, t)}</span>}
      {item.listing && <PricePill item={item} rates={rates} />}
    </button>
  );
});

export const NftRow = memo(function NftRow({ item, colors, rates, showTime, highlight, onOpen }: Props) {
  const { t } = useI18n();
  const c = item.backdrop ? colors.get(item.backdrop.name) : undefined;
  const attrs = [item.model, item.backdrop, item.symbol]
    .filter((a): a is NonNullable<typeof a> => !!a)
    .map((a) => (a.rarity != null ? `${a.name} ${a.rarity}%` : a.name))
    .join(' · ');
  return (
    <button type="button" className={highlight ? 'row fresh' : 'row'} onClick={() => onOpen(item)}>
      <span className="row-thumb" style={c ? { background: c.edgeColor } : undefined}>
        <img src={img.nft(item.slug, 'small')} alt="" loading="lazy" />
      </span>
      <span className="row-main">
        <span className="row-title">
          {item.gift} <span className="muted">#{item.num}</span>
        </span>
        <span className="row-sub">{attrs || '—'}</span>
      </span>
      <span className="row-end">
        {showTime && item.listing?.listedAt && <span className="row-time">{timeAgo(item.listing.listedAt, t)}</span>}
        <span className="row-price">{item.listing && <PricePill item={item} rates={rates} />}</span>
      </span>
    </button>
  );
});
