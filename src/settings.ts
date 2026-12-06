import { useCallback, useEffect, useState } from 'react';
import type { Lang } from './i18n.tsx';
import type { SortKey, SortOrder } from '../shared/types.ts';

export interface Settings {
  /** null: follow the browser. */
  lang: Lang | null;
  theme: 'dark' | 'light';
  noAnimations: boolean;
  view: 'grid' | 'list';
  /** Saved sort per tab, when the user ticked "remember". */
  savedSort: { gifts?: [SortKey, SortOrder]; sales?: [SortKey, SortOrder] };
}

const KEY = 'nzswap.settings';

const defaults: Settings = {
  lang: null,
  theme: 'dark',
  noAnimations: false,
  view: 'grid',
  savedSort: {},
};

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return { ...defaults, noAnimations: prefersReduced ?? false, ...raw };
  } catch {
    return defaults;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(settings));
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.classList.toggle('no-anim', settings.noAnimations);
  }, [settings]);

  const update = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);
  return [settings, update] as const;
}
