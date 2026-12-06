import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { IconCheck, IconChevron, IconSearch } from './Icons.tsx';
import { useI18n } from '../i18n.tsx';

export interface Option {
  value: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
}

interface Props {
  id: string;
  value: string | null;
  options: Option[];
  allLabel: string;
  disabled?: boolean;
  disabledText?: string;
  loading?: boolean;
  onChange: (value: string | null) => void;
}

export function Select({ id, value, options, allLabel, disabled, disabledText, loading, onChange }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const selected = options.find((o) => o.value === value) ?? null;

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => o.label.toLowerCase().includes(s)) : options;
  }, [q, options]);
  // Row 0 is "all".
  const rows = useMemo<(Option | null)[]>(() => (q.trim() ? filtered : [null, ...filtered]), [q, filtered]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQ('');
      const idx = value ? options.findIndex((o) => o.value === value) + 1 : 0;
      setActive(Math.max(0, idx));
    }
  }, [open, value, options]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (o: Option | null) => {
    onChange(o ? o.value : null);
    setOpen(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(rows.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (rows.length) choose(rows[active] ?? null);
    } else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className={`select ${open ? 'open' : ''}`} ref={root}>
      <button
        id={id}
        type="button"
        className="select-button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {disabled ? (
          <span className="select-placeholder">{disabledText}</span>
        ) : selected ? (
          <>
            {selected.icon && <span className="select-icon">{selected.icon}</span>}
            <span className="select-value">{selected.label}</span>
          </>
        ) : (
          <span className="select-value">{allLabel}</span>
        )}
        <IconChevron size={18} className="select-chevron" />
      </button>
      {open && (
        <div className="select-pop" role="dialog">
          <label className="select-search">
            <IconSearch size={16} />
            <input
              autoFocus
              value={q}
              placeholder={t('filters.search')}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
              aria-controls={`${id}-list`}
            />
          </label>
          <ul className="select-list" role="listbox" id={`${id}-list`} ref={listRef}>
            {loading && <li className="select-empty">{t('nft.loading')}</li>}
            {!loading && rows.length === 0 && <li className="select-empty">{t('filters.nothing')}</li>}
            {rows.map((o, i) => (
              <li
                key={o ? o.value : '__all'}
                data-i={i}
                role="option"
                aria-selected={o ? o.value === value : value == null}
                className={`select-option ${i === active ? 'active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o)}
              >
                {o?.icon && <span className="select-icon">{o.icon}</span>}
                <span className="select-option-label">{o ? o.label : allLabel}</span>
                {o?.hint && <span className="select-hint">{o.hint}</span>}
                {(o ? o.value === value : value == null) && <IconCheck size={16} className="select-check" />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
