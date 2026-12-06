// Builds data/snapshot.json and data/fragment.json for the static site
// (GitHub Pages). Run by .github/workflows/pages.yml every half hour:
//
//   OUT_DIR=dist/data PREV_URL=https://<user>.github.io/<repo>/data/ node scripts/snapshot.ts
//
// - issued counts: highest NFT number with a picture on nft.fragment.com,
//   continued from the previous snapshot;
// - upgrades: numbers issued since the previous snapshot ("just upgraded");
// - total supply: from t.me pages, a few collections per run (t.me limits requests);
// - Fragment lots: the public listing pages, cheapest and dearest 60 per gift.
//
// Gift names come from @GiftChanges — thanks to @GiftChanges for this API (api.changes.tg).

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getGiftNames, giftSlug } from '../server/sources/changes.ts';
import { nftExists, listFragment } from '../server/sources/fragment.ts';
import { searchPortals } from '../server/sources/portals.ts';
import { Throttled, fetchTelegramNft } from '../server/sources/telegram.ts';
import { findIssued } from '../shared/issued.ts';
import type { FragmentLots, Snapshot } from '../shared/snapshot.ts';

const OUT_DIR = process.env.OUT_DIR || 'dist/data';
const PREV_URL = process.env.PREV_URL || defaultPrevUrl();
/** t.me pages fetched per run to learn total supply. */
const TOTALS_PER_RUN = Number(process.env.TOTALS_PER_RUN ?? 20);
const KEEP_UPGRADES_MS = 7 * 24 * 3600_000;
const MAX_UPGRADES = 5000;
const MAX_RANGE = 300;

function defaultPrevUrl(): string | null {
  const repo = process.env.GITHUB_REPOSITORY; // "owner/name"
  if (!repo) return null;
  const [owner, name] = repo.split('/');
  return `https://${owner.toLowerCase()}.github.io/${name}/data/`;
}

async function loadPrev<T>(file: string): Promise<T | null> {
  if (!PREV_URL) return null;
  try {
    const res = await fetch(`${PREV_URL}${file}?t=${Date.now()}`);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function seedFromPortals(name: string, slug: string): Promise<number> {
  try {
    const res = await searchPortals({ gift: name, sort: 'external_collection_number desc', offset: 0, limit: 1 });
    const n = res.items[0]?.num ?? 0;
    return n > 0 && (await nftExists(slug, n, 'high')) ? n : 0;
  } catch {
    return 0;
  }
}

async function main() {
  const t0 = Date.now();
  const [names, prev, prevLots] = await Promise.all([
    getGiftNames(),
    loadPrev<Snapshot>('snapshot.json'),
    loadPrev<FragmentLots>('fragment.json'),
  ]);
  console.log(`${names.length} gifts; previous snapshot: ${prev ? new Date(prev.updatedAt).toISOString() : 'none'}`);
  const now = Date.now();

  // Issued counts and new upgrades.
  const gifts: Snapshot['gifts'] = {};
  const fresh: Snapshot['upgrades'] = [];
  await Promise.all(
    names.map(async (name) => {
      const slug = giftSlug(name);
      const before = prev?.gifts[name]?.issued ?? null;
      try {
        const start = Math.max(before ?? 0, await seedFromPortals(name, slug));
        const issued = await findIssued(start, (n) => nftExists(slug, n, 'high'), 3);
        if (issued > 0) gifts[name] = { issued, total: prev?.gifts[name]?.total ?? null };
        if (before != null && issued > before) fresh.push([name, Math.max(before + 1, issued - MAX_RANGE + 1), issued, now]);
      } catch (e) {
        console.warn(`issued ${name}: ${(e as Error).message}`);
        if (prev?.gifts[name]) gifts[name] = prev.gifts[name];
      }
    }),
  );
  console.log(`issued counts: ${Object.keys(gifts).length} collections, ${fresh.length} with new numbers (${Date.now() - t0} ms)`);

  // Total supply for collections that lack it.
  let fetched = 0;
  for (const name of Object.keys(gifts)) {
    if (gifts[name].total != null || fetched >= TOTALS_PER_RUN) continue;
    fetched++;
    try {
      const page = await fetchTelegramNft(`${giftSlug(name)}-1`);
      if (page?.total) gifts[name].total = page.total;
    } catch (e) {
      if (e instanceof Throttled) {
        console.warn('t.me is limiting requests; totals continue next run');
        break;
      }
    }
  }

  let budget = MAX_UPGRADES;
  const upgrades = [...fresh.sort((a, b) => b[2] - b[1] - (a[2] - a[1])), ...(prev?.upgrades ?? [])].filter((r) => {
    if (now - r[3] > KEEP_UPGRADES_MS || budget <= 0) return false;
    budget -= r[2] - r[1] + 1;
    return true;
  });

  // Fragment lots, cheapest and dearest first page per gift.
  const lots: FragmentLots['lots'] = {};
  let failed = 0;
  for (const name of Object.keys(gifts)) {
    try {
      const pages = await Promise.all([listFragment(name, 'price_asc'), listFragment(name, 'price_desc')]);
      const byNum = new Map<number, number>();
      for (const it of pages.flat()) if (it.listing) byNum.set(it.num, it.listing.priceTon);
      if (byNum.size) lots[name] = [...byNum].sort((a, b) => a[1] - b[1]);
    } catch {
      failed++;
      if (prevLots?.lots[name]) lots[name] = prevLots.lots[name];
    }
  }
  console.log(`fragment lots: ${Object.values(lots).reduce((s, l) => s + l.length, 0)} (${failed} gifts failed)`);

  const snapshot: Snapshot = { v: 1, updatedAt: now, gifts, upgrades };
  const fragment: FragmentLots = { v: 1, updatedAt: now, lots };
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(join(OUT_DIR, 'snapshot.json'), JSON.stringify(snapshot));
  await writeFile(join(OUT_DIR, 'fragment.json'), JSON.stringify(fragment));
  console.log(`written to ${OUT_DIR} in ${Date.now() - t0} ms`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
