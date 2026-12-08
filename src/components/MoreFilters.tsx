import { type ReactNode, useState } from 'react';
import { Modal, Toggle } from './Modal.tsx';
import {
  IconCoins,
  IconComment,
  IconDollar,
  IconFlame,
  IconHalf,
  IconHammer,
  IconLayers,
  IconLink,
  IconMoon,
  IconStar,
  IconTag,
  IconUser,
  MarketIcon,
  StarIcon,
  TonIcon,
  UsdtIcon,
  marketLabel,
} from './Icons.tsx';
import { useI18n, type Key } from '../i18n.tsx';
import { STATIC } from '../env.ts';
import type { ExtraFilters } from '../filters.ts';
import {
  ALL_MARKETS,
  AVAILABLE_MARKETS,
  SELECTABLE_MARKETS,
  type Currency,
  type Market,
  type OwnerKind,
  type Rates,
} from '../../shared/types.ts';

interface Props {
  value: ExtraFilters;
  rates: Rates | null;
  /** Markets the site can read right now (more once the proxy has a key). */
  available?: Market[];
  onApply: (v: ExtraFilters) => void;
  onClose: () => void;
}

const CURRENCIES: { id: Currency; label: string; icon: ReactNode }[] = [
  { id: 'TON', label: 'TON', icon: <TonIcon size={16} className="ton-blue" /> },
  { id: 'USDT', label: 'USDT', icon: <UsdtIcon size={16} /> },
  { id: 'STARS', label: 'Stars', icon: <StarIcon size={16} /> },
];

function Row({
  icon,
  color,
  title,
  checked,
  onChange,
  disabled,
  badge,
  children,
}: {
  icon: ReactNode;
  color: string;
  title: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  badge?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`mf-row ${disabled ? 'disabled' : ''}`}>
      <div className="mf-head">
        <span className="mf-icon" style={{ background: color }}>
          {icon}
        </span>
        <span className="mf-title">{title}</span>
        {badge && <span className="mf-badge">{badge}</span>}
        <Toggle checked={checked} onChange={onChange} disabled={disabled} label={title} />
      </div>
      {checked && children && <div className="mf-body">{children}</div>}
    </div>
  );
}

function Chips<T extends string>({
  options,
  selected,
  onChange,
  multi = true,
  disabledIds = [],
  disabledTitle,
}: {
  options: { id: T; label: string; icon?: ReactNode }[];
  selected: T[];
  onChange: (v: T[]) => void;
  multi?: boolean;
  disabledIds?: T[];
  disabledTitle?: string;
}) {
  return (
    <div className="chips">
      {options.map((o) => {
        const on = selected.includes(o.id);
        const disabled = disabledIds.includes(o.id);
        return (
          <button
            key={o.id}
            type="button"
            className={`chip ${on && !disabled ? 'on' : ''}`}
            disabled={disabled}
            title={disabled ? disabledTitle : undefined}
            aria-pressed={on && !disabled}
            onClick={() => {
              if (!multi) return onChange([o.id]);
              const next = on ? selected.filter((x) => x !== o.id) : [...selected, o.id];
              if (next.length) onChange(next);
            }}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function MoreFilters({ value, rates, available = AVAILABLE_MARKETS, onApply, onClose }: Props) {
  const { t, fmt } = useI18n();
  const [d, setD] = useState<ExtraFilters>(value);
  const set = <K extends keyof ExtraFilters>(k: K, v: ExtraFilters[K]) => setD((x) => ({ ...x, [k]: v }));

  const markets = d.markets.filter((m) => available.includes(m));
  const exampleStars = rates?.tonUsd ? Math.round((100 * rates.tonUsd) / rates.starUsd) : 10000;
  const exampleUsdt = rates?.tonUsd ? Math.round(100 * rates.tonUsd) : 100;
  const unit = CURRENCIES.find((c) => c.id === d.priceCurrency)!.label;

  const keepOneLink = (count: number, keep: () => void, all: () => void) => (
    <button type="button" className="link-button" onClick={count > 1 ? keep : all}>
      {count > 1 ? t('more.keepOne') : t('more.selectAll')}
    </button>
  );

  return (
    <Modal onClose={onClose} label={t('more.title')} className="modal-sheet more-filters">
      <header className="sheet-head">
        <button type="button" className="link-button" onClick={onClose}>
          {t('more.cancel')}
        </button>
        <h2>{t('more.title')}</h2>
        <span />
      </header>

      <div className="sheet-body">
        <section className="mf-group">
          <Row icon={<IconTag size={18} />} color="#5cbf68" title={t('more.forSale')} checked={d.forSale} onChange={(v) => set('forSale', v)}>
            <div className="mf-sub">
              <span>{t('more.markets')}</span>
              {keepOneLink(
                markets.length,
                () => set('markets', markets.slice(0, 1)),
                () => set('markets', [...SELECTABLE_MARKETS]),
              )}
            </div>
            <Chips<Market>
              options={ALL_MARKETS.map((m) => ({ id: m, label: marketLabel(m), icon: <MarketIcon market={m} size={20} /> }))}
              selected={markets}
              disabledIds={ALL_MARKETS.filter((m) => !available.includes(m))}
              disabledTitle={t('more.marketUnavailable')}
              onChange={(v) => set('markets', v)}
            />
          </Row>

          <Row icon={<IconDollar size={18} />} color="#3db3a0" title={t('more.price')} checked={d.price} onChange={(v) => set('price', v)}>
            <div className="mf-sub">
              <span>{t('more.currency')}</span>
            </div>
            <div className="segmented">
              {CURRENCIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={d.priceCurrency === c.id ? 'on' : ''}
                  onClick={() => set('priceCurrency', c.id)}
                >
                  {c.icon}
                  {c.label}
                </button>
              ))}
            </div>
            <div className="range-inputs">
              <label className="range-input">
                <span>{t('more.from')}</span>
                <input inputMode="decimal" placeholder={t('more.any')} value={d.priceMin} onChange={(e) => set('priceMin', e.target.value)} />
                <em>{unit}</em>
              </label>
              <span className="range-dash">—</span>
              <label className="range-input">
                <span>{t('more.to')}</span>
                <input inputMode="decimal" placeholder={t('more.any')} value={d.priceMax} onChange={(e) => set('priceMax', e.target.value)} />
                <em>{unit}</em>
              </label>
            </div>
            <p className="mf-hint">{t('more.priceHint', { stars: fmt(exampleStars), usdt: fmt(exampleUsdt) })}</p>
          </Row>

          <Row icon={<IconCoins size={18} />} color="#9c7b4f" title={t('more.currency')} checked={d.pay} onChange={(v) => set('pay', v)}>
            <div className="mf-sub">
              <span>{t('more.payWith')}</span>
              {keepOneLink(
                d.payCurrencies.length,
                () => set('payCurrencies', d.payCurrencies.slice(0, 1)),
                () => set('payCurrencies', ['TON', 'USDT', 'STARS']),
              )}
            </div>
            <Chips<Currency>
              options={CURRENCIES.map((c) => ({ id: c.id, label: c.label }))}
              selected={d.payCurrencies}
              onChange={(v) => set('payCurrencies', v)}
            />
          </Row>
        </section>

        <section className="mf-group">
          <Row icon={<IconHammer size={18} />} color="#f0932b" title={t('more.crafted')} checked={d.crafted} onChange={(v) => set('crafted', v)} />
          <Row icon={<IconFlame size={18} />} color="#e5493a" title={t('more.burned')} checked={false} onChange={() => {}} disabled badge={t('more.noData')} />
          <Row icon={<IconHalf size={18} />} color="#8e8e93" title={t('more.mono')} checked={d.mono} onChange={(v) => set('mono', v)}>
            <div className="mf-sub">
              <span>{t('more.monoMatch')}</span>
              <span className="accent">{d.monoMatch}%+</span>
            </div>
            <input
              type="range"
              className="slider"
              min={30}
              max={100}
              step={5}
              value={d.monoMatch}
              style={{ ['--p' as string]: `${((d.monoMatch - 30) / 70) * 100}%` }}
              onChange={(e) => set('monoMatch', Number(e.target.value))}
              aria-label={t('more.monoMatch')}
            />
          </Row>
          <Row icon={<IconComment size={18} />} color="#3b82f6" title={t('more.comment')} checked={false} onChange={() => {}} disabled badge={t('more.noData')} />
          <Row icon={<IconMoon size={18} />} color="#9b59f0" title={t('more.stale')} checked={d.stale} onChange={(v) => set('stale', v)}>
            <p className="mf-hint">{t('more.staleHint')}</p>
          </Row>
        </section>

        <section className="mf-group">
          <Row
            icon={<IconLayers size={18} />}
            color="#e5395f"
            title={t('more.copies')}
            checked={d.copies && !STATIC}
            disabled={STATIC}
            badge={STATIC ? t('more.noData') : undefined}
            onChange={(v) => setD((x) => ({ ...x, copies: v, unique: v ? false : x.unique }))}
          >
            <p className="mf-hint">{t('more.copiesHint')}</p>
          </Row>
          <Row
            icon={<IconStar size={18} />}
            color="#f5c518"
            title={t('more.unique')}
            checked={d.unique && !STATIC}
            disabled={STATIC}
            badge={STATIC ? t('more.noData') : undefined}
            onChange={(v) => setD((x) => ({ ...x, unique: v, copies: v ? false : x.copies }))}
          >
            <p className="mf-hint">{t('more.uniqueHint')}</p>
          </Row>
          <Row icon={<IconLink size={18} />} color="#5fb0d0" title={t('more.chain')} checked={d.chain && !STATIC} disabled={STATIC} badge={STATIC ? t('more.noData') : undefined} onChange={(v) => set('chain', v)}>
            <Chips<'yes' | 'no'>
              multi={false}
              options={[
                { id: 'yes', label: t('more.chainYes') },
                { id: 'no', label: t('more.chainNo') },
              ]}
              selected={[d.chainValue]}
              onChange={(v) => set('chainValue', v[0])}
            />
          </Row>
          <Row icon={<IconUser size={18} />} color="#5a5ce0" title={t('more.owner')} checked={d.owner && !STATIC} disabled={STATIC} badge={STATIC ? t('more.noData') : undefined} onChange={(v) => set('owner', v)}>
            <Chips<OwnerKind>
              options={(['account', 'hidden', 'blockchain'] as OwnerKind[]).map((k) => ({
                id: k,
                label: t(`more.owner${k === 'account' ? 'Account' : k === 'hidden' ? 'Hidden' : 'Chain'}` as Key),
              }))}
              selected={d.ownerKinds}
              onChange={(v) => set('ownerKinds', v)}
            />
          </Row>
        </section>
      </div>

      <footer className="sheet-foot">
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => {
            onApply(d);
            onClose();
          }}
        >
          {t('more.apply')}
        </button>
      </footer>
    </Modal>
  );
}
