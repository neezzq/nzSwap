// Catalog data from @GiftChanges — https://api.changes.tg (thanks to @GiftChanges for this API).
// Gifts, models, backdrops, patterns (symbols) with rarity, plus pictures.

import { Limiter, cached, cachedBy, fetchJson } from '../http.ts';

export const CHANGES_API = 'https://api.changes.tg';
const limiter = new Limiter(6, 30);

export interface CatalogModel {
  name: string;
  telegramName?: string | null;
  rarity: number;
  rarityPermille: number;
  crafted?: boolean;
  rarityTier?: string | null;
}

export interface CatalogBackdrop {
  name: string;
  backdropId?: number;
  rarity: number;
  hex: { centerColor: string; edgeColor: string; patternColor: string; textColor: string };
}

export interface CatalogSymbol {
  name: string;
  rarity: number;
}

export interface GiftDetail {
  gift: { name: string; id: string; releasedAt?: number | null; upgradableAt?: number | null };
  models: CatalogModel[];
  backdrops: CatalogBackdrop[];
  symbols: CatalogSymbol[];
}

export const getGiftNames = cached(10 * 60_000, () =>
  fetchJson<string[]>(`${CHANGES_API}/gifts`, { limiter }),
);

export const getNameToId = cached(10 * 60_000, () =>
  fetchJson<Record<string, string>>(`${CHANGES_API}/names`, { limiter }),
);

export interface GiftDate {
  releasedAt: number | null;
  upgradableAt: number | null;
}

/** Release dates keyed by gift id (/dates lists every gift, oldest release first). */
export const getDates = cached(30 * 60_000, async () => {
  const raw = await fetchJson<{ id: string; releasedAt?: number | null; upgradableAt?: number | null }[]>(
    `${CHANGES_API}/dates`,
    { limiter },
  );
  const out = new Map<string, GiftDate>();
  for (const e of raw) out.set(String(e.id), { releasedAt: e.releasedAt ?? null, upgradableAt: e.upgradableAt ?? null });
  return out;
});

export const getGiftDetail = cachedBy<string, GiftDetail>(
  30 * 60_000,
  (name) => fetchJson<GiftDetail>(`${CHANGES_API}/gift/${encodeURIComponent(name)}`, { limiter }),
  300,
);

export interface CraftsResponse {
  gifts: { name: string; craftedModels: { name: string }[] }[];
}

/** Map gift name -> set of crafted model names. */
export const getCraftedModels = cached(15 * 60_000, async () => {
  const res = await fetchJson<CraftsResponse>(`${CHANGES_API}/crafts`, { limiter });
  const map = new Map<string, Set<string>>();
  for (const g of res.gifts ?? []) map.set(g.name, new Set(g.craftedModels.map((m) => m.name)));
  return map;
});

export const getAllBackdrops = cached(60 * 60_000, () =>
  fetchJson<CatalogBackdrop[]>(`${CHANGES_API}/backdrops`, { limiter }),
);

/** Telegram NFT slug prefix for a gift name: "Durov's Cap" -> "DurovsCap". */
export function giftSlug(name: string): string {
  return name.replace(/[^\p{L}\p{N}]/gu, '');
}

export function modelPngUrl(gift: string, model: string, size = 64) {
  return `${CHANGES_API}/model/${encodeURIComponent(gift)}/${encodeURIComponent(model)}.png?size=${size}`;
}

export { limiter as changesLimiter };
