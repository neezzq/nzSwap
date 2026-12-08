// On-chain lots (Getgems, MarketApp, Fragment) read from tonapi.io: each gift
// collection is walked 100 NFTs at a time; an NFT on sale carries a `sale` with
// the market and the price. Free tier: about 1 request per second, so the walk
// is slow and runs in a loop, collection after collection.

import { ONCHAIN, type Attr, type Lot, type Provider, backfillAttributes, dropUnseen, getState, hasLot, saveLots, setState } from '../db.ts';
import { giftKey, giftSlug, log } from '../util.ts';
import { giftNames, tonapi } from './catalog.ts';
import { roundDone, status } from '../status.ts';

interface TonapiSale {
  market?: { name?: string; address?: string };
  price?: { value?: string; decimals?: number; currency_type?: string; token_name?: string };
}

interface TonapiNft {
  address: string;
  metadata?: { name?: string; attributes?: { trait_type?: string; value?: string }[] };
  sale?: TonapiSale;
}

interface TonapiCollection {
  address: string;
  raw_collection_content?: string;
  metadata?: { external_link?: string; name?: string };
}

// ---------------------------------------------------------------- addresses

function crc16(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** "0:abcd…" -> user-friendly bounceable "EQ…" (base64url), as wallets and markets show it. */
export function friendly(raw: string): string {
  const [wc, hex] = raw.split(':');
  const buf = new Uint8Array(36);
  buf[0] = 0x11;
  buf[1] = Number(wc) & 0xff;
  buf.set(Buffer.from(hex, 'hex'), 2);
  const crc = crc16(buf.subarray(0, 34));
  buf[34] = crc >> 8;
  buf[35] = crc & 0xff;
  return Buffer.from(buf).toString('base64url');
}

// ---------------------------------------------------------------- collections

/** Address of the on-chain collection of a gift, found once and kept (rechecked daily when missing). */
async function collectionAddress(name: string): Promise<string | null> {
  const key = `tonapi:col:${giftKey(name)}`;
  const known = getState<{ address: string | null; at: number }>(key);
  if (known && (known.address || Date.now() - known.at < 24 * 3600_000)) return known.address;

  const want = giftKey(name);
  const contentMark = Buffer.from(`/collection/${want}.json`).toString('hex');
  // Collections are named in the plural: "Plush Pepes", "Jelly Bunnies".
  const variants = [...new Set([`${name}s`, name.replace(/y$/, 'ies'), `${name}es`, name])];
  const tried = new Set<string>();
  for (const q of variants) {
    const res = await tonapi<{ addresses?: { address: string; name?: string; trust?: string }[] }>(
      `/accounts/search?name=${encodeURIComponent(q)}`,
    );
    for (const a of res.addresses ?? []) {
      if (tried.has(a.address) || !/· account$/.test(a.name ?? '') || a.trust === 'blacklist') continue;
      tried.add(a.address);
      const col = await tonapi<TonapiCollection>(`/nfts/collections/${a.address}`).catch(() => null);
      if (!col) continue;
      const link = (col.metadata?.external_link ?? '').toLowerCase();
      if (link === `https://fragment.com/gifts/${want}` || (col.raw_collection_content ?? '').includes(contentMark)) {
        setState(key, { address: col.address, at: Date.now() });
        log('tonapi', `collection ${name}: ${col.address}`);
        return col.address;
      }
      if (tried.size >= 6) break;
    }
  }
  setState(key, { address: null, at: Date.now() });
  return null;
}

// ---------------------------------------------------------------- lots

function market(name: string | undefined): Provider | null {
  const n = (name ?? '').toLowerCase();
  if (n.includes('getgems')) return 'getgems';
  if (n.includes('marketapp') || n.includes('market app')) return 'marketapp';
  if (n.includes('fragment')) return 'fragment';
  return null;
}

const unknownMarkets = new Map<string, number>();

function toLot(gift: string, colAddress: string, nft: TonapiNft): Lot | null {
  const sale = nft.sale;
  if (!sale) return null;
  const provider = market(sale.market?.name);
  if (!provider) {
    const m = sale.market?.name ?? '(none)';
    unknownMarkets.set(m, (unknownMarkets.get(m) ?? 0) + 1);
    return null;
  }
  // Only lots priced in TON itself; jetton prices (USDT and others) are skipped.
  if (sale.price?.currency_type !== 'native') return null;
  const price = Number(sale.price.value) / 10 ** (sale.price.decimals ?? 9);
  if (!Number.isFinite(price) || price <= 0) return null;
  const num = Number(/#(\d+)\s*$/.exec(nft.metadata?.name ?? '')?.[1]);
  if (!Number.isInteger(num) || num <= 0) return null;
  const attr = (t: string): Attr | null => {
    const a = nft.metadata?.attributes?.find((x) => x.trait_type?.toLowerCase() === t);
    return a?.value ? { name: a.value, rarity: null } : null;
  };
  const slug = `${giftSlug(gift)}-${num}`;
  const link =
    provider === 'getgems'
      ? `https://getgems.io/collection/${friendly(colAddress)}/${friendly(nft.address)}`
      : provider === 'fragment'
        ? `https://fragment.com/gift/${slug.toLowerCase()}`
        : null;
  return {
    provider,
    slug,
    collection: gift,
    number: num,
    model: attr('model'),
    backdrop: attr('backdrop'),
    symbol: attr('symbol'),
    crafted: false,
    priceTon: price,
    priceStars: null,
    link,
  };
}

/** Walks one collection; returns how many lots are on sale in it. */
async function walkCollection(gift: string, address: string): Promise<number> {
  const primedKey = `tonapi:primed:${giftKey(gift)}`;
  const primed = !!getState<boolean>(primedKey);
  const start = Date.now();
  let onSale = 0;
  for (let offset = 0; ; offset += 100) {
    const res = await tonapi<{ nft_items?: TonapiNft[] }>(`/nfts/collections/${address}/items?limit=100&offset=${offset}`);
    const items = res.nft_items ?? [];
    const lots = items.map((n) => toLot(gift, address, n)).filter((l): l is Lot => !!l);
    // A lot we did not know, found after the first full walk, was listed since the last walk.
    const now = Date.now();
    saveLots(lots, 'approx', (l) => (primed && !hasLot(l.provider, l.slug) ? now : null));
    onSale += lots.length;
    if (items.length < 100) break;
  }
  const gone = dropUnseen(ONCHAIN, gift, start);
  if (!primed) setState(primedKey, true);
  if (gone) log('tonapi', `${gift}: ${gone} lots gone`);
  return onSale;
}

/** One round over every gift collection. Returns the pause before the next round. */
export async function tonapiRound(): Promise<number> {
  const names = await giftNames();
  if (!names.length) return 60_000;
  const t0 = Date.now();
  let lots = 0;
  let cols = 0;
  for (const name of names) {
    const address = await collectionAddress(name).catch((e) => {
      log('tonapi', `collection ${name}:`, e instanceof Error ? e.message : e);
      return null;
    });
    if (!address) continue;
    cols++;
    lots += await walkCollection(name, address).catch((e) => {
      log('tonapi', `${name}:`, e instanceof Error ? e.message : e);
      return 0;
    });
    status.tonapi.progress = `${cols} collections`;
  }
  backfillAttributes();
  roundDone('tonapi');
  log('tonapi', `round done: ${cols} collections, ${lots} lots, ${Math.round((Date.now() - t0) / 1000)} s`);
  if (unknownMarkets.size) {
    log('tonapi', 'skipped markets:', Object.fromEntries(unknownMarkets));
    unknownMarkets.clear();
  }
  return 60_000;
}
