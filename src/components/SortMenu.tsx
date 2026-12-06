import { useEffect, useRef, useState } from 'react';
import { IconArrowUp, IconCheck, IconSort } from './Icons.tsx';
import { useI18n, type Key } from '../i18n.tsx';
import type { SortKey, SortOrder, Tab } from '../../shared/types.ts';

interface Props {
  tab: Tab;
  sort: SortKey;
  order: SortOrder;
  saved: boolean;
  disabled?: boolean;
  onChange: (sort: SortKey, order: SortOrder) => void;
  onSave: (save: boolean) => void;
}

const KEYS: Record<Tab, SortKey[]> = {
  gifts: ['number', 'name', 'price', 'score'],
  sales: ['date', 'price', 'number', 'name', 'score'],
};

export function SortMenu({ tab, sort, order, saved, disabled, onChange, onSave }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={root}>
      <button type="button" className="tool-button" disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <IconSort size={18} />
        <span className="sort-label">{t(`sort.${sort}` as Key)}</span>
        <IconArrowUp size={16} className={order === 'desc' ? 'flip' : ''} />
      </button>
      {/* On phones the menu is a bottom sheet; this dims the page behind it. */}
      {open && <div className="menu-scrim" onClick={() => setOpen(false)} />}
      {open && (
        <div className="menu" role="menu">
          {KEYS[tab].map((k) => (
            <button
              key={k}
              type="button"
              role="menuitemradio"
              aria-checked={sort === k}
              className="menu-item"
              title={k === 'score' ? t('sort.scoreHint') : undefined}
              onClick={() => onChange(k, k === 'date' || k === 'score' ? 'desc' : k === sort ? order : 'asc')}
            >
              {t(`sort.${k}` as Key)}
              {sort === k && <IconCheck size={16} className="accent" />}
            </button>
          ))}
          <div className="menu-sep" />
          {(['asc', 'desc'] as SortOrder[]).map((o) => (
            <button key={o} type="button" role="menuitemradio" aria-checked={order === o} className="menu-item" onClick={() => onChange(sort, o)}>
              {t(`sort.${o}` as Key)}
              {order === o && <IconCheck size={16} className="accent" />}
            </button>
          ))}
          <label className="menu-check">
            <input type="checkbox" checked={saved} onChange={(e) => onSave(e.target.checked)} />
            <span>
              {t('sort.save')}
              <small>{t('sort.saveHint')}</small>
            </span>
          </label>
        </div>
      )}
    </div>
  );
}
