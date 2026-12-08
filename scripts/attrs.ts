// Model, backdrop and symbol of freshly upgraded gifts, for the "just upgraded"
// feed of the static site.
//
// Fragment publishes metadata for only some NFTs, but every NFT has an
// animation on nft.fragment.com. Its model and pattern are recognised by a
// fingerprint of their shapes (shared/lottie.ts), matched against the
// fingerprints of every model and symbol animation that @GiftChanges serves:
// thanks to @GiftChanges for this API (api.changes.tg). The backdrop is
// recognised by its two colours.

import { gunzipSync } from 'node:zlib';
import { CHANGES_API, getAllBackdrops, getGiftDetail, giftSlug } from '../server/sources/changes.ts';
import { nftCdnLimiter } from '../server/sources/fragment.ts';
import { Limiter, fetchBuffer, fetchJson } from '../server/http.ts';
import { type GiftFingerprints, type Lottie, fingerprint, listSignature, readNftLottie } from '../shared/lottie.ts';
import type { FingerprintIndex, UpgradeAttrs, UpgradeRange } from '../shared/snapshot.ts';

/** Gentler than the site's own limiter: the first run fetches a few thousand files. */
const changes = new Limiter(6, 40);
const enc = encodeURIComponent;

async function lottieFp(kind: 'model' | 'symbol', gift: string, name: string): Promise<string> {
  const buf = await fetchBuffer(`${CHANGES_API}/${kind}/${enc(gift)}/${enc(name)}.tgs`, { limiter: changes, timeoutMs: 30_000 });
  return fingerprint(JSON.parse(gunzipSync(buf).toString('utf8')) as Lottie);
}

export interface BuiltIndex {
  index: FingerprintIndex;
  /** Browser files, data/fp/<slug>.json. */
  perGift: Map<string, GiftFingerprints>;
}

/**
 * Fingerprints of every model and symbol, per gift. A gift is fetched again
 * only when its model or symbol list changed (a new crafted model, say), so
 * after the first run this costs one catalog request per gift. Gifts in
 * `order` go first; new work stops after `budgetMs`, and the rest waits for
 * the next run.
 */
export async function buildFingerprints(order: string[], prev: FingerprintIndex | null, budgetMs: number): Promise<BuiltIndex> {
  const t0 = Date.now();
  const index: FingerprintIndex = { v: 1, symbols: { ...prev?.symbols }, gifts: {} };
  const perGift = new Map<string, GiftFingerprints>();
  let rebuilt = 0;
  let fetched = 0;
  let failed = 0;

  for (const gift of order) {
    const old = prev?.gifts[gift];
    let detail;
    try {
      detail = await getGiftDetail(gift);
    } catch {
      if (old) index.gifts[gift] = old;
      continue;
    }
    const models = detail.models.map((m) => m.name);
    const symbols = detail.symbols.map((s) => s.name);
    const sig = listSignature(models, symbols);
    let entry = old;

    const fresh = old?.sig === sig && symbols.every((s) => index.symbols[s]);
    if (!fresh && Date.now() - t0 < budgetMs) {
      let complete = true;
      const m: Record<string, string> = {};
      // A model can be added to a gift later, so known fingerprints are kept by name.
      const known = new Map(Object.entries(old?.m ?? {}).map(([fp, name]) => [name, fp]));
      await Promise.all([
        ...models.map(async (name) => {
          try {
            let fp = known.get(name);
            if (!fp) {
              fetched++;
              fp = await lottieFp('model', gift, name);
            }
            m[fp] = name;
          } catch {
            complete = false;
            failed++;
          }
        }),
        ...symbols
          .filter((s) => !index.symbols[s])
          .map(async (name) => {
            try {
              fetched++;
              index.symbols[name] = await lottieFp('symbol', gift, name);
            } catch {
              complete = false;
              failed++;
            }
          }),
      ]);
      // An incomplete gift keeps an empty signature, so the next run tries again.
      entry = { sig: complete ? sig : '', m };
      rebuilt++;
    }
    if (!entry) continue;
    index.gifts[gift] = entry;
    const s: Record<string, string> = {};
    for (const name of symbols) if (index.symbols[name]) s[index.symbols[name]] = name;
    perGift.set(gift, { sig: entry.sig, m: entry.m, s });
  }
  console.log(
    `fingerprints: ${perGift.size} gifts indexed, ${rebuilt} rebuilt, ${fetched} files fetched, ${failed} failed (${Date.now() - t0} ms)`,
  );
  return { index, perGift };
}

/**
 * Recognises the newest numbers of the feed that are not known yet, up to
 * `max` animations per run, and keeps what earlier runs found while the
 * numbers are still in the feed.
 */
export async function detectUpgrades(
  ranges: UpgradeRange[],
  perGift: Map<string, GiftFingerprints>,
  prev: UpgradeAttrs | null,
  max: number,
  now: number,
): Promise<UpgradeAttrs> {
  const t0 = Date.now();
  const backdrops = new Map((await getAllBackdrops()).map((b) => [`${b.hex.centerColor}|${b.hex.edgeColor}`.toLowerCase(), b.name]));
  const attrs: UpgradeAttrs['attrs'] = {};
  const todo: [string, number][] = [];
  for (const [gift, from, to] of ranges) {
    const before = prev?.attrs[gift] ?? {};
    for (let n = to; n >= from; n--) {
      const known = before[n];
      if (known) (attrs[gift] ??= {})[n] = known;
      else if (perGift.has(gift)) todo.push([gift, n]);
    }
  }
  const work = todo.slice(0, max);

  let found = 0;
  let unmatched = 0;
  await Promise.all(
    work.map(async ([gift, n]) => {
      const fps = perGift.get(gift)!;
      try {
        const lottie = await fetchJson<Lottie>(`https://nft.fragment.com/gift/${giftSlug(gift).toLowerCase()}-${n}.lottie.json`, {
          limiter: nftCdnLimiter,
          timeoutMs: 30_000,
        });
        const info = readNftLottie(lottie);
        const model = info.model ? fps.m[info.model] : undefined;
        const symbol = info.symbol ? fps.s[info.symbol] : undefined;
        const backdrop = backdrops.get(`${info.center}|${info.edge}`);
        // Only complete answers are kept; the rest is tried again next run.
        if (model && backdrop && symbol) {
          (attrs[gift] ??= {})[n] = [model, backdrop, symbol];
          found++;
        } else unmatched++;
      } catch {
        unmatched++;
      }
    }),
  );
  console.log(
    `upgrade attributes: ${found} recognised, ${unmatched} not, ${todo.length - work.length} left for the next run (${Date.now() - t0} ms)`,
  );
  return { v: 1, updatedAt: now, attrs };
}
