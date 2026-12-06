// Resolves one NFT's attributes (and, when asked, its owner) from the cheapest
// source that has them: local index -> Fragment metadata JSON -> t.me page.

import { type NftRow, getNftRow, upsertCollectionTotal, upsertNft } from './db.ts';
import type { GiftInfo } from './catalog.ts';
import { getGiftDetail } from './sources/changes.ts';
import { fetchFragmentMeta } from './sources/fragment.ts';
import { Throttled, fetchTelegramNft, tmeLimiter } from './sources/telegram.ts';
import type { NftItem } from '../shared/types.ts';

const OWNER_TTL = 15 * 60_000;

/** Rarity (%) of a gift's model, backdrop and pattern from the api.changes.tg catalog. */
async function rarities(gift: string) {
  try {
    const d = await getGiftDetail(gift);
    return {
      model: new Map(d.models.map((m) => [m.name, m.rarity])),
      backdrop: new Map(d.backdrops.map((b) => [b.name, b.rarity])),
      symbol: new Map(d.symbols.map((s) => [s.name, s.rarity])),
    };
  } catch {
    return null;
  }
}

export async function storeAttributes(
  gift: string,
  slug: string,
  num: number,
  attrs: { model: string; backdrop: string; symbol: string },
  source: 'fragment' | 'portals',
  rarity?: { model?: number | null; backdrop?: number | null; symbol?: number | null },
): Promise<NftRow> {
  const r = rarity ? null : await rarities(gift);
  const row: NftRow = {
    slug,
    gift,
    num,
    model: attrs.model,
    backdrop: attrs.backdrop,
    symbol: attrs.symbol,
    model_rarity: rarity?.model ?? r?.model.get(attrs.model) ?? null,
    backdrop_rarity: rarity?.backdrop ?? r?.backdrop.get(attrs.backdrop) ?? null,
    symbol_rarity: rarity?.symbol ?? r?.symbol.get(attrs.symbol) ?? null,
    owner_kind: null,
    owner_name: null,
    owner_address: null,
    footer: null,
    source,
    owner_at: null,
    fetched_at: Date.now(),
  };
  upsertNft(row);
  return getNftRow(slug) ?? row;
}

/** Saves the market's attributes for listed NFTs, so they become searchable. */
export function rememberListed(items: NftItem[]) {
  for (const it of items) {
    if (!it.model || !it.backdrop || !it.symbol) continue;
    const existing = getNftRow(it.slug);
    if (existing?.model) continue;
    void storeAttributes(
      it.gift,
      it.slug,
      it.num,
      { model: it.model.name, backdrop: it.backdrop.name, symbol: it.symbol.name },
      'portals',
      { model: it.model.rarity, backdrop: it.backdrop.rarity, symbol: it.symbol.rarity },
    );
  }
}

export interface Resolved {
  row: NftRow | null;
  /** True when owner data was wanted but t.me could not be asked right now. */
  ownerUnavailable?: boolean;
  /** True when t.me says the number does not exist. */
  missing?: boolean;
}

export async function resolveNft(
  g: GiftInfo,
  num: number,
  opts: { owner?: boolean; priority?: 'high' | 'low' } = {},
): Promise<Resolved> {
  const slug = `${g.slug}-${num}`;
  let row = getNftRow(slug) ?? null;
  const ownerFresh = !!row?.owner_at && Date.now() - row.owner_at < OWNER_TTL;

  if (opts.owner && !ownerFresh) {
    // Do not queue up behind many others: t.me allows only a few pages per half minute.
    if (tmeLimiter.pending < 3) {
      try {
        const p = await fetchTelegramNft(slug);
        if (!p) return { row, missing: !row };
        if (p.total != null) upsertCollectionTotal(g.name, p.total);
        const out: NftRow = {
          slug,
          gift: g.name,
          num,
          model: p.model?.name ?? null,
          backdrop: p.backdrop?.name ?? null,
          symbol: p.symbol?.name ?? null,
          model_rarity: p.model?.rarity ?? null,
          backdrop_rarity: p.backdrop?.rarity ?? null,
          symbol_rarity: p.symbol?.rarity ?? null,
          owner_kind: p.owner.kind,
          owner_name: p.owner.name ?? null,
          owner_address: p.owner.address ?? null,
          footer: p.footer,
          source: 'telegram',
          owner_at: Date.now(),
          fetched_at: Date.now(),
        };
        upsertNft(out);
        return { row: getNftRow(slug) ?? out };
      } catch (e) {
        if (!(e instanceof Throttled)) console.warn(`[t.me] ${slug}: ${(e as Error).message}`);
      }
    }
    if (row?.model) return { row, ownerUnavailable: true };
    const fr = await fetchFragmentMeta(slug, opts.priority).catch(() => null);
    if (fr) row = await storeAttributes(g.name, slug, num, fr, 'fragment');
    return { row, ownerUnavailable: true };
  }

  if (row?.model) return { row };
  const fr = await fetchFragmentMeta(slug, opts.priority).catch(() => null);
  if (fr) row = await storeAttributes(g.name, slug, num, fr, 'fragment');
  return { row };
}
