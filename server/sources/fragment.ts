// Fixed-price gift listings from Fragment's public listing pages (fragment.com/gifts).
// Fragment renders the first 60 lots per query as HTML; we read only that page.

import { Limiter, cachedBy, fetchText, htmlToText } from '../http.ts';
import { giftSlug } from './changes.ts';
import type { NftItem } from '../../shared/types.ts';

const limiter = new Limiter(2, 400);

export type FragmentSort = 'price_asc' | 'price_desc' | 'listed';

const load = cachedBy<string, NftItem[]>(
  90_000,
  async (key) => {
    const [gift, sort] = key.split('\u0000');
    const path = gift ? `/gifts/${giftSlug(gift).toLowerCase()}` : '/gifts';
    const { text } = await fetchText(`https://fragment.com${path}?sort=${sort}&filter=sale`, { limiter });
    return parseFragmentList(text);
  },
  200,
);

export function parseFragmentList(html: string): NftItem[] {
  const out: NftItem[] = [];
  const re = /<a href="\/gift\/([a-z0-9-]+)[^"]*" class="tm-grid-item">([\s\S]*?)<\/a>/g;
  for (const m of html.matchAll(re)) {
    const body = m[2];
    if (body.includes('tm-timer')) continue; // auctions: price is a running bid
    const name = body.match(/<span class="item-name">([\s\S]*?)<\/span>/);
    const value = body.match(/tm-grid-item-value[^>]*>([\s\S]*?)<\/div>/);
    const numM = m[1].match(/-(\d+)$/);
    if (!name || !value || !numM) continue;
    const price = Number(htmlToText(value[1]).replace(/[,\s]/g, ''));
    if (!Number.isFinite(price) || price <= 0) continue;
    const gift = htmlToText(name[1]);
    const num = Number(numM[1]);
    out.push({
      slug: `${giftSlug(gift)}-${num}`,
      gift,
      num,
      model: null,
      backdrop: null,
      symbol: null,
      listing: {
        market: 'fragment',
        price,
        currency: 'TON',
        priceTon: price,
        listedAt: null,
        url: `https://fragment.com/gift/${m[1]}`,
      },
    });
  }
  return out;
}

export function listFragment(gift: string | undefined, sort: FragmentSort): Promise<NftItem[]> {
  return load(`${gift ?? ''}\u0000${sort}`);
}

// ------------------------------------------------------------------
// nft.fragment.com: a rendered picture for every issued NFT, and NFT
// metadata JSON (model, backdrop, symbol) for many of them.

export const nftCdnLimiter = new Limiter(10, 30);

const NFT_CDN = 'https://nft.fragment.com/gift';

/** True when the NFT picture exists, i.e. the number has been issued. */
export async function nftExists(giftSlug: string, num: number, priority: 'high' | 'low' = 'low'): Promise<boolean> {
  const res = await fetchText(`${NFT_CDN}/${giftSlug.toLowerCase()}-${num}.medium.jpg`, {
    method: 'HEAD',
    limiter: nftCdnLimiter,
    priority,
    acceptStatus: [404],
  });
  return res.status === 200;
}

export interface FragmentMeta {
  model: string;
  backdrop: string;
  symbol: string;
}

/** Attributes from nft.fragment.com/gift/<slug>.json; null when Fragment has none. */
export async function fetchFragmentMeta(slug: string, priority: 'high' | 'low' = 'high'): Promise<FragmentMeta | null> {
  const res = await fetchText(`${NFT_CDN}/${slug.toLowerCase()}.json`, {
    limiter: nftCdnLimiter,
    priority,
    acceptStatus: [404],
  });
  if (res.status !== 200) return null;
  const json = JSON.parse(res.text) as { attributes?: { trait_type: string; value: string }[] };
  const get = (t: string) => json.attributes?.find((a) => a.trait_type === t)?.value;
  const model = get('Model');
  const backdrop = get('Backdrop');
  const symbol = get('Symbol');
  return model && backdrop && symbol ? { model, backdrop, symbol } : null;
}
