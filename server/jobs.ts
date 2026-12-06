// Background work:
//  - issued counts per collection, found by checking which NFT pictures exist
//    on nft.fragment.com; every increase is recorded as "just upgraded",
//  - the search index crawler (Fragment metadata JSON, numbers in order),
//  - model colour histograms for the "monochrome" filter.

import { sleep, fetchBuffer } from './http.ts';
import {
  getCollections,
  getCrawlNext,
  getModelHists,
  getNftRows,
  indexedCounts,
  insertUpgrades,
  pruneUpgrades,
  saveModelHist,
  setCrawlNext,
  upsertCollection,
} from './db.ts';
import { type GiftInfo, getCatalog } from './catalog.ts';
import { storeAttributes } from './nft.ts';
import { fetchFragmentMeta, nftCdnLimiter, nftExists } from './sources/fragment.ts';
import { changesLimiter, getGiftDetail, modelPngUrl } from './sources/changes.ts';
import { searchPortals } from './sources/portals.ts';
import { decodePng, hueHistogram } from './colors.ts';

const CYCLE_MS = Number(process.env.ISSUED_CYCLE_MS || 60_000);
const CRAWL_RPS = Number(process.env.CRAWL_RPS ?? 2);
const MAX_UPGRADES_PER_STEP = 300;

/** Gifts a user recently searched with index-only filters; crawled first. */
const priority = new Map<string, number>();
let countsReady = false;

export function prioritize(gifts: string[]) {
  const until = Date.now() + 15 * 60_000;
  for (const g of gifts) priority.set(g, until);
}

/** In-memory copy of model colour histograms, keyed `${gift}\0${model}`. */
export const modelHists = getModelHists();

/**
 * Highest issued number, given a number known to exist (`lo`, 0 if none).
 * Gallops upwards, then binary searches the gap.
 */
async function findIssued(slug: string, lo: number): Promise<number> {
  const exists = (n: number) => nftExists(slug, n, 'high');
  let step = 1;
  let hi = lo + 1;
  while (await exists(hi)) {
    lo = hi;
    step *= 2;
    hi = lo + step;
  }
  // lo exists (or is 0), hi does not.
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await exists(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

async function seedFromPortals(g: GiftInfo): Promise<number> {
  try {
    const res = await searchPortals({ gift: g.name, sort: 'external_collection_number desc', offset: 0, limit: 1 });
    const n = res.items[0]?.num ?? 0;
    return n > 0 && (await nftExists(g.slug, n)) ? n : 0;
  } catch {
    return 0;
  }
}

async function refreshIssued(g: GiftInfo, prev: number | null) {
  const start = prev ?? (await seedFromPortals(g));
  const issued = await findIssued(g.slug, start);
  if (prev != null && issued > prev) {
    insertUpgrades(g.name, g.slug, Math.max(prev + 1, issued - MAX_UPGRADES_PER_STEP + 1), issued, Date.now());
  }
  if (issued > 0) upsertCollection(g.name, g.slug, issued, null);
}

async function issuedLoop() {
  let first = true;
  for (;;) {
    const t0 = Date.now();
    try {
      const gifts = await getCatalog();
      const cols = getCollections();
      await Promise.all(
        gifts.map((g) =>
          refreshIssued(g, cols.get(g.name)?.issued ?? null).catch((e) =>
            console.warn(`[issued] ${g.name}: ${(e as Error).message}`),
          ),
        ),
      );
      if (first) console.log(`[issued] counts ready for ${gifts.length} collections in ${Date.now() - t0} ms`);
      countsReady = true;
      first = false;
      pruneUpgrades(5000);
    } catch (e) {
      console.warn('[issued]', (e as Error).message);
    }
    await sleep(Math.max(5000, CYCLE_MS - (Date.now() - t0)));
  }
}

function pickCrawlTarget(gifts: GiftInfo[]): GiftInfo | null {
  const now = Date.now();
  const counts = indexedCounts();
  const open = gifts.filter((g) => g.issued && getCrawlNext(g.name) <= g.issued);
  for (const [name, until] of priority) {
    if (until < now) {
      priority.delete(name);
      continue;
    }
    const g = open.find((x) => x.name === name);
    if (g) return g;
  }
  // Otherwise the collection with the lowest coverage, small ones first on ties.
  open.sort(
    (a, b) =>
      (counts.get(a.name) ?? 0) / a.issued! - (counts.get(b.name) ?? 0) / b.issued! || a.issued! - b.issued!,
  );
  return open[0] ?? null;
}

async function crawlLoop() {
  if (!CRAWL_RPS) return;
  const batch = Math.max(1, Math.round(CRAWL_RPS * 5));
  for (;;) {
    try {
      // Wait for issued counts, and let user requests through first.
      if (!countsReady || nftCdnLimiter.highPending > 0) {
        await sleep(500);
        continue;
      }
      const gifts = await getCatalog();
      const g = pickCrawlTarget(gifts);
      if (!g) {
        await sleep(30_000);
        continue;
      }
      const start = getCrawlNext(g.name);
      const end = Math.min(g.issued!, start + batch - 1);
      const slugs: string[] = [];
      for (let n = start; n <= end; n++) slugs.push(`${g.slug}-${n}`);
      const have = getNftRows(slugs);
      const t0 = Date.now();
      let fetched = 0;
      await Promise.all(
        slugs.map(async (s, i) => {
          if (have.get(s.toLowerCase())?.model) return;
          fetched++;
          const meta = await fetchFragmentMeta(s, 'low').catch(() => null);
          if (meta) await storeAttributes(g.name, s, start + i, meta, 'fragment');
        }),
      );
      setCrawlNext(g.name, end + 1);
      await sleep(Math.max(0, (fetched / CRAWL_RPS) * 1000 - (Date.now() - t0)));
    } catch (e) {
      console.warn('[crawl]', (e as Error).message);
      await sleep(5000);
    }
  }
}

async function colorsLoop() {
  for (;;) {
    try {
      const gifts = await getCatalog();
      const ordered = [...gifts].sort((a, b) => (priority.has(b.name) ? 1 : 0) - (priority.has(a.name) ? 1 : 0));
      let did = 0;
      for (const g of ordered) {
        const detail = await getGiftDetail(g.name);
        for (const m of detail.models) {
          const key = `${g.name}\u0000${m.name}`;
          if (modelHists.has(key)) continue;
          try {
            const png = await fetchBuffer(modelPngUrl(g.name, m.name, 64), { limiter: changesLimiter, priority: 'low' });
            const img = decodePng(png);
            if (!img) continue;
            const hist = hueHistogram(img);
            modelHists.set(key, hist);
            saveModelHist(g.name, m.name, hist);
            did++;
          } catch (e) {
            console.warn(`[colors] ${g.name}/${m.name}: ${(e as Error).message}`);
          }
          await sleep(80);
        }
      }
      if (!did) await sleep(30 * 60_000);
    } catch (e) {
      console.warn('[colors]', (e as Error).message);
      await sleep(30_000);
    }
  }
}

export function startJobs() {
  if (process.env.JOBS === '0') return;
  void issuedLoop();
  void crawlLoop();
  void colorsLoop();
}
