// Reads a single collectible from its public page, https://t.me/nft/<Slug>-<number>.
// The page lists owner, model, backdrop and symbol (with rarity) and the
// collection's "issued/total" quantity.
//
// t.me serves the full page only a few times per half minute to one address;
// after that it returns a stripped page without the table. We keep to that
// limit: one request at a time, spaced out, and back off when we see the
// stripped page. t.me is used only for owner data on the detail view.

import { Limiter, fetchText, htmlToText } from '../http.ts';

export const tmeLimiter = new Limiter(1, Number(process.env.TME_INTERVAL_MS || 6500));

export class Throttled extends Error {}

export interface ParsedNft {
  title: string | null;
  model: { name: string; rarity: number | null } | null;
  backdrop: { name: string; rarity: number | null } | null;
  symbol: { name: string; rarity: number | null } | null;
  owner: { kind: 'account' | 'blockchain' | 'hidden'; name?: string; address?: string };
  issued: number | null;
  total: number | null;
  footer: string | null;
}

function parseAttr(cell: string): { name: string; rarity: number | null } {
  const m = cell.match(/<mark>\s*([\d.,]+)\s*%\s*<\/mark>/);
  const rarity = m ? Number(m[1].replace(',', '.')) : null;
  const name = htmlToText(cell.replace(/<mark>[\s\S]*?<\/mark>/, ''));
  return { name, rarity: Number.isFinite(rarity) ? rarity : null };
}

export function parseNftPage(html: string): ParsedNft | null {
  const table = html.match(/<table class="table tgme_gift_table">([\s\S]*?)<\/table>/);
  if (!table) return null;
  const rows = new Map<string, string>();
  let footer: string | null = null;
  for (const m of table[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const row = m[1];
    const th = row.match(/<th>([\s\S]*?)<\/th>\s*<td>([\s\S]*?)<\/td>/);
    if (th) rows.set(htmlToText(th[1]).toLowerCase(), th[2]);
    const f = row.match(/<th colspan="2" class="footer">([\s\S]*?)<\/th>/);
    if (f) footer = htmlToText(f[1]);
  }

  const ownerCell = rows.get('owner');
  let owner: ParsedNft['owner'] = { kind: 'hidden' };
  if (ownerCell) {
    const addr = ownerCell.match(/class="tgme_gift_owner_address">([\s\S]*?)<\/span>/);
    if (addr) owner = { kind: 'blockchain', address: htmlToText(addr[1]) };
    else {
      // Emoji are images with the glyph in <b>; keep the glyph.
      const name = htmlToText(ownerCell.replace(/<i class="emoji"[^>]*><b>([\s\S]*?)<\/b><\/i>/g, '$1'));
      owner = name ? { kind: 'account', name } : { kind: 'hidden' };
    }
  }

  const qty = rows.get('quantity');
  let issued: number | null = null;
  let total: number | null = null;
  if (qty) {
    const q = htmlToText(qty).replace(/[\s ]/g, '');
    const m = q.match(/^(\d+)\/(\d+)/);
    if (m) {
      issued = Number(m[1]);
      total = Number(m[2]);
    } else {
      const one = q.match(/^(\d+)/);
      if (one) issued = Number(one[1]);
    }
  }

  const titleM = html.match(/<meta property="og:title" content="([^"]*)"/);
  return {
    title: titleM ? htmlToText(titleM[1]) : null,
    model: rows.has('model') ? parseAttr(rows.get('model')!) : null,
    backdrop: rows.has('backdrop') ? parseAttr(rows.get('backdrop')!) : null,
    symbol: rows.has('symbol') ? parseAttr(rows.get('symbol')!) : null,
    owner,
    issued,
    total,
    footer,
  };
}

const inflight = new Map<string, Promise<ParsedNft | null>>();

/**
 * Reads t.me/nft/<slug>. Resolves null when the number does not exist,
 * throws Throttled when t.me served the stripped page.
 */
export function fetchTelegramNft(slug: string): Promise<ParsedNft | null> {
  const key = slug.toLowerCase();
  const running = inflight.get(key);
  if (running) return running;
  const p = (async () => {
    const res = await fetchText(`https://t.me/nft/${slug}`, {
      limiter: tmeLimiter,
      redirect: 'manual',
      acceptStatus: [301, 302, 404],
      retries: 0,
    });
    if (res.status !== 200) return null;
    const parsed = parseNftPage(res.text);
    if (!parsed) {
      tmeLimiter.pause(30_000);
      throw new Throttled('t.me is limiting requests');
    }
    return parsed;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
