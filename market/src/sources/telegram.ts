// Telegram's own resale market, read through the official MTProto method
// payments.getResaleStarGifts with the user's account (session made by
// `npm run tg:login`). Calls are paced (TG_GAP_MS) and FLOOD_WAIT is obeyed.
//
// Two kinds of call take turns:
//   - fresh: the newest lots of one gift (the default order is newest listing
//     first); round-robin over gifts, so a new listing shows up within minutes;
//   - sweep: every lot of one gift, page by page, so lots that were sold or
//     taken off sale can be dropped.

import fs from 'node:fs';
import { TelegramClient, type tl } from '@mtcute/node';
import Long from 'long';
import { config, telegramConfigured } from '../config.ts';
import { type Attr, type Lot, dropCollectionsExcept, dropUnseen, hasLot, saveLots } from '../db.ts';
import { Pacer, log, sleep } from '../util.ts';
import { refreshRate, starsToTon } from './catalog.ts';
import { roundDone, status } from '../status.ts';

interface Gift {
  id: Long;
  title: string;
  resale: number;
  /** attributes_hash from the last answer: Telegram then leaves the attribute list out. */
  hash?: Long;
  /** The newest lots were read once: from then on an unknown lot on top is a new listing. */
  primed?: boolean;
}

const pacer = new Pacer(config.tgGapMs);
let tg: TelegramClient | null = null;
let gifts: Gift[] = [];
let giftsAt = 0;

// ---------------------------------------------------------------- client

export function newClient(): TelegramClient {
  return new TelegramClient({
    apiId: config.tgApiId,
    apiHash: config.tgApiHash,
    storage: config.tgSession,
    logLevel: 2, // warnings and errors only
    initConnectionOptions: { deviceModel: 'nzSwap market', appVersion: '0.1' },
  });
}

/** Connects with the saved session. False when there is no session or it was revoked. */
async function connect(): Promise<boolean> {
  if (!fs.existsSync(config.tgSession)) return false;
  const client = newClient();
  try {
    await client.connect();
    const me = await client.getMe();
    log('telegram', `signed in as user ${me.id}`);
    tg = client;
    return true;
  } catch (e) {
    log('telegram', 'no usable session:', e instanceof Error ? e.message : e);
    await client.destroy().catch(() => {});
    return false;
  }
}

/** One MTProto call, paced. FLOOD_WAIT pauses every Telegram call for the time asked. */
async function call<T extends tl.RpcMethod>(req: T): Promise<tl.RpcCallReturn[T['_']]> {
  for (let attempt = 0; ; attempt++) {
    await pacer.wait();
    try {
      return await tg!.call(req);
    } catch (e) {
      const text = (e as { text?: string }).text ?? '';
      const m = /^FLOOD_WAIT_(\d+)$/.exec(text) ?? /^FLOOD_PREMIUM_WAIT_(\d+)$/.exec(text);
      if (m && attempt < 3) {
        const s = Number(m[1]);
        log('telegram', `FLOOD_WAIT ${s} s`);
        status.telegram.error = `flood_wait ${s}s`;
        pacer.cool((s + 1) * 1000);
        continue;
      }
      throw e;
    }
  }
}

// ---------------------------------------------------------------- data

const num = (v: Long | number | undefined | null) => (v == null ? 0 : typeof v === 'number' ? v : v.toNumber());

async function loadGifts() {
  const res = await call({ _: 'payments.getStarGifts', hash: 0 });
  if (res._ !== 'payments.starGifts') return;
  const old = new Map(gifts.map((g) => [g.id.toString(), g]));
  const list: Gift[] = [];
  for (const g of res.gifts) {
    if (g._ !== 'starGift' || !g.title) continue;
    const resale = num(g.availabilityResale);
    if (resale <= 0) continue;
    const prev = old.get(g.id.toString());
    list.push({ id: g.id, title: g.title, resale, hash: prev?.hash, primed: prev?.primed });
  }
  // Busiest gifts first: they get new listings most often.
  list.sort((a, b) => b.resale - a.resale);
  gifts = list;
  giftsAt = Date.now();
  const dropped = dropCollectionsExcept('telegram', list.map((g) => g.title));
  log('telegram', `${list.length} gifts on resale, ${list.reduce((s, g) => s + g.resale, 0)} lots` + (dropped ? `, ${dropped} dropped` : ''));
}

function rarity(r: tl.TypeStarGiftAttributeRarity | undefined): number | null {
  return r?._ === 'starGiftAttributeRarity' ? r.permille / 10 : null;
}

function toLot(g: tl.TypeStarGift): Lot | null {
  if (g._ !== 'starGiftUnique' || !g.slug || !g.num) return null;
  let ton: number | null = null;
  let stars: number | null = null;
  for (const a of g.resellAmount ?? []) {
    if (a._ === 'starsTonAmount') ton = num(a.amount) / 1e9;
    else if (a._ === 'starsAmount') stars = num(a.amount);
  }
  const priceTon = ton ?? (stars != null && !g.resaleTonOnly ? starsToTon(stars) : null);
  if (priceTon == null || !(priceTon > 0)) return null;
  let model: Attr | null = null;
  let backdrop: Attr | null = null;
  let symbol: Attr | null = null;
  for (const a of g.attributes ?? []) {
    if (a._ === 'starGiftAttributeModel') model = { name: a.name, rarity: rarity(a.rarity) };
    else if (a._ === 'starGiftAttributeBackdrop') backdrop = { name: a.name, rarity: rarity(a.rarity) };
    else if (a._ === 'starGiftAttributePattern') symbol = { name: a.name, rarity: rarity(a.rarity) };
  }
  return {
    provider: 'telegram',
    slug: g.slug,
    collection: g.title,
    number: g.num,
    model,
    backdrop,
    symbol,
    crafted: !!g.crafted,
    priceTon,
    priceStars: g.resaleTonOnly ? null : stars,
    link: `https://t.me/nft/${g.slug}`,
  };
}

async function resale(gift: Gift, offset: string, limit: number) {
  const res = await call({
    _: 'payments.getResaleStarGifts',
    giftId: gift.id,
    offset,
    limit,
    attributesHash: gift.hash ?? Long.ZERO,
  });
  if (res.attributesHash) gift.hash = res.attributesHash;
  return { lots: res.gifts.map(toLot).filter((l): l is Lot => !!l), next: res.nextOffset ?? '', count: res.count };
}

// ---------------------------------------------------------------- loops

let freshIdx = 0;
const sweep = { idx: 0, offset: '', start: 0, lots: 0, roundStart: 0 };

async function freshStep() {
  const gift = gifts[freshIdx++ % gifts.length];
  const { lots } = await resale(gift, '', 50);
  const now = Date.now();
  saveLots(lots, 'approx', (l) => (gift.primed && !hasLot(l.provider, l.slug) ? now : null));
  gift.primed = true;
}

async function sweepStep() {
  if (sweep.idx >= gifts.length) {
    const s = Math.round((Date.now() - sweep.roundStart) / 1000);
    log('telegram', `sweep done: ${sweep.lots} lots, ${s} s`);
    roundDone('telegram');
    Object.assign(sweep, { idx: 0, offset: '', start: 0, lots: 0, roundStart: 0 });
  }
  if (!sweep.roundStart) sweep.roundStart = Date.now();
  const gift = gifts[sweep.idx];
  if (!sweep.offset) sweep.start = Date.now();
  const { lots, next } = await resale(gift, sweep.offset, 100);
  saveLots(lots, 'approx', () => null);
  sweep.lots += lots.length;
  if (next && next !== sweep.offset && lots.length) {
    sweep.offset = next;
  } else {
    dropUnseen(['telegram'], gift.title, sweep.start);
    sweep.idx++;
    sweep.offset = '';
  }
  status.telegram.progress = `sweep ${sweep.idx}/${gifts.length}`;
}

/** Runs forever: waits for a session, then alternates fresh and sweep calls. */
export async function runTelegram(): Promise<never> {
  status.telegram.enabled = true;
  if (!telegramConfigured()) {
    status.telegram.error = 'not_configured';
    log('telegram', 'TG_API_ID / TG_API_HASH not set: Telegram resale is off');
    for (;;) await sleep(3600_000);
  }
  while (!(await connect())) {
    status.telegram.error = 'no_session';
    await sleep(5 * 60_000);
  }
  status.telegram.error = null;
  for (let tick = 0; ; tick++) {
    try {
      await refreshRate();
      if (!gifts.length || Date.now() - giftsAt > 30 * 60_000) await loadGifts();
      if (!gifts.length) {
        await sleep(60_000);
        continue;
      }
      if (tick % 2 === 0) await freshStep();
      else await sweepStep();
      if (status.telegram.error?.startsWith('flood_wait')) status.telegram.error = null;
    } catch (e) {
      const text = (e as { text?: string }).text ?? (e instanceof Error ? e.message : String(e));
      log('telegram', 'error:', text);
      status.telegram.error = text;
      if (/AUTH_KEY|SESSION_REVOKED|USER_DEACTIVATED/.test(text)) {
        await tg?.destroy().catch(() => {});
        tg = null;
        while (!(await connect())) await sleep(5 * 60_000);
      } else {
        // Skip a gift that keeps failing instead of stalling the sweep on it.
        if (tick % 2 === 1) {
          sweep.idx++;
          sweep.offset = '';
        }
        await sleep(10_000);
      }
    }
  }
}

