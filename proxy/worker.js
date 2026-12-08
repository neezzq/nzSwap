// nzSwap proxy for the Swift Gifts partner API (https://partners.swiftgifts.tg).
//
// The browser never sees the key: it lives in the Worker secret SWIFTGIFTS_KEY.
// Two read-only routes are forwarded, with whitelisted fields, cached for a few
// seconds and paced under the key's rate limits (3 rps and 2 rps).
//
//   GET  /health        { ok, key }; with ?check=1 it also makes one upstream call
//   POST /aggregator    lots on sale across markets   (upstream POST /api/aggregator)
//   POST /actions       latest market actions         (upstream POST /api/actions/markets)
//
// Query parameters: page and limit, and mode for /actions. The body is JSON; it
// may be sent as text/plain so that browsers skip the CORS preflight.
//
// Allowed browser origins: the ALLOWED_ORIGINS variable (comma-separated), or
// DEFAULT_ORIGINS. A request from any other origin is refused. Requests without
// an Origin header (curl, servers) are served: CORS only binds browsers.

const UPSTREAM = 'https://partners.swiftgifts.tg/api';
const DEFAULT_ORIGINS =
  'https://neezzq.github.io,http://localhost:5173,http://localhost:4173,http://127.0.0.1:5173,http://127.0.0.1:4173';

const MARKETS = ['markets', 'offchain', 'mrkt', 'portals', 'tonnel', 'onchain', 'fragment', 'getgems', 'marketapp', 'swift'];
const SORTS = [
  'price asc',
  'price desc',
  'listed_at desc',
  'external_collection_number asc',
  'external_collection_number desc',
  'model_rarity asc',
  'model_rarity desc',
  'name asc',
  'name desc',
];
const TYPES = ['buy', 'listing', 'change_price'];
const MODES = ['all', 'default', 'symbol', 'number_only', 'collection_number', 'collection', 'number', 'model', 'pattern', 'backdrop'];

// ttl: how long an answer is reused; gap: minimum time between upstream calls
// from one isolate (the key allows 3 rps on /aggregator and 2 rps on /actions).
const ROUTES = {
  aggregator: { upstream: '/aggregator', ttl: 20000, gap: 350 },
  actions: { upstream: '/actions/markets', ttl: 10000, gap: 520 },
};

// Item fields passed on to the browser. Everything else, such as the purchase
// payload in "options" and contract addresses, is dropped.
const ITEM_FIELDS = [
  'provider',
  'price',
  'totalPrice',
  'seller_price_ton',
  'sale_price_ton',
  'price_ton',
  'title',
  'number',
  'slug',
  'link',
  'listed_at',
  'date',
  'is_crafted',
  'premarket',
  'on_auction',
  'attributes',
  'normalized',
  'event_id',
  'event_type',
];

const STALE_MS = 5 * 60 * 1000; // serve an older answer when upstream fails
const MAX_WAIT_MS = 6000; // queue longer than this answers 429 at once
const MAX_ENTRIES = 400;
const TIMEOUT_MS = 15000;

const cache = new Map(); // key -> { at, status, text }
const nextSlot = {}; // route -> earliest time of the next upstream call
const coolUntil = {}; // route -> time until which upstream asked us to wait

// ---------------------------------------------------------------- input

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function str(v, max = 200) {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t && t.length <= max ? t : undefined;
}

function strs(v, maxItems = 40) {
  if (typeof v === 'string') v = [v];
  if (!Array.isArray(v)) return undefined;
  const out = [];
  for (const s of v) {
    const t = str(s, 120);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= maxItems) break;
  }
  return out.length ? out.sort() : undefined;
}

function num(v, min, max) {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

function int(v, min, max) {
  const n = num(v, min, max);
  return n !== undefined && Number.isInteger(n) ? n : undefined;
}

const oneOf = (v, list) => (list.includes(v) ? v : undefined);

function compact(o) {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

function aggregatorRequest(url, b) {
  const p = url.searchParams;
  const query = { page: int(p.get('page'), 0, 1000) ?? 0, limit: int(p.get('limit'), 1, 100) ?? 60 };
  const market = (strs(b.market, 10) ?? []).filter((m) => MARKETS.includes(m));
  const body = compact({
    collections: strs(b.collections),
    models: strs(b.models),
    symbols: strs(b.symbols),
    backdrops: strs(b.backdrops),
    item_num_from: int(b.item_num_from, 0, 1e7),
    item_num_to: int(b.item_num_to, 0, 1e7),
    min_price: num(b.min_price, 0, 1e9),
    max_price: num(b.max_price, 0, 1e9),
    market: market.length ? market : undefined,
    sort_by: oneOf(b.sort_by, SORTS),
  });
  return { query, body };
}

function actionsRequest(url, b) {
  const p = url.searchParams;
  const query = compact({
    page: int(p.get('page'), 0, 35) ?? 0,
    limit: int(p.get('limit'), 1, 100),
    mode: oneOf(p.get('mode'), MODES),
  });
  const market = oneOf(b.market, ['offchain', 'onchain']);
  const body = compact({
    type: oneOf(b.type, TYPES) ?? 'listing',
    collection: str(b.collection),
    model: str(b.model),
    symbol: str(b.symbol),
    backdrop: str(b.backdrop),
    number: int(b.number, 1, 1e7),
    min_price: num(b.min_price, 0, 1e9),
    max_price: num(b.max_price, 0, 1e9),
    market: market ? [market] : undefined,
  });
  return { query, body };
}

// ---------------------------------------------------------------- output

function slim(it) {
  if (!isObj(it)) return null;
  const out = {};
  for (const k of ITEM_FIELDS) if (it[k] !== undefined && it[k] !== null) out[k] = it[k];
  return out;
}

function shape(route, data) {
  if (route === 'aggregator') {
    return {
      total: typeof data.total === 'number' ? data.total : null,
      has_more: !!(data.has_more ?? data.hasMore),
      items: Array.isArray(data.items) ? data.items.map(slim).filter(Boolean) : [],
      meta: isObj(data.meta) ? data.meta : null,
    };
  }
  return {
    type: data.type ?? null,
    page: data.page ?? null,
    items: Array.isArray(data.markets) ? data.markets.map(slim).filter(Boolean) : [],
  };
}

// ---------------------------------------------------------------- upstream

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitSlot(route) {
  const now = Date.now();
  const at = Math.max(now, nextSlot[route] ?? 0);
  if (at - now > MAX_WAIT_MS) return false;
  nextSlot[route] = at + ROUTES[route].gap;
  if (at > now) await sleep(at - now);
  return true;
}

function remember(key, entry) {
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
}

async function callUpstream(env, route, query, body) {
  const url = new URL(UPSTREAM + ROUTES[route].upstream);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'X-API-KEY': env.SWIFTGIFTS_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (res.ok && isObj(data)) return { status: 200, body: shape(route, data) };
  if (res.status === 429) {
    const ra = Math.min(120, Math.max(1, Math.ceil(Number(res.headers.get('Retry-After')) || 5)));
    coolUntil[route] = Date.now() + ra * 1000;
    return { status: 429, body: { error: 'rate_limited', retry_after: ra } };
  }
  if (res.status === 402) return { status: 502, body: { error: 'key_inactive' } };
  if (res.status === 401 || res.status === 403) return { status: 502, body: { error: 'key_rejected' } };
  if (res.status === 400) {
    const detail = isObj(data) ? (data.error ?? data.message ?? '') : text;
    return { status: 400, body: { error: 'bad_request', detail: String(detail).slice(0, 300) } };
  }
  return { status: 502, body: { error: 'upstream', status: res.status } };
}

async function forward(env, route, query, body) {
  const key = route + ' ' + JSON.stringify(query) + ' ' + JSON.stringify(body);
  const fresh = () => {
    const hit = cache.get(key);
    return hit && Date.now() - hit.at < ROUTES[route].ttl ? hit : null;
  };
  const stale = () => {
    const hit = cache.get(key);
    return hit && Date.now() - hit.at < STALE_MS ? { ...hit, stale: true } : null;
  };

  let hit = fresh();
  if (hit) return { ...hit, cached: true };
  const cool = (coolUntil[route] ?? 0) - Date.now();
  if (cool > 0) return stale() ?? reply(429, { error: 'rate_limited', retry_after: Math.ceil(cool / 1000) });
  if (!(await waitSlot(route))) return stale() ?? reply(429, { error: 'busy', retry_after: 2 });
  // Another request may have filled the cache while this one waited its turn.
  hit = fresh();
  if (hit) return { ...hit, cached: true };

  let res;
  try {
    res = await callUpstream(env, route, query, body);
  } catch {
    res = { status: 504, body: { error: 'upstream_unreachable' } };
  }
  const out = reply(res.status, res.body);
  if (res.status === 200) {
    remember(key, out);
    return out;
  }
  return stale() ?? out;
}

const reply = (status, body) => ({ at: Date.now(), status, text: JSON.stringify(body), body });

// ---------------------------------------------------------------- http

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cors = { Vary: 'Origin' };
    if (origin) {
      if (!allowed.includes(origin)) return json({ error: 'origin_not_allowed' }, 403, cors);
      cors['Access-Control-Allow-Origin'] = origin;
      cors['Access-Control-Expose-Headers'] = 'Retry-After, X-Proxy-Cache';
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/' || path === '/health') {
      const out = { ok: true, key: !!env.SWIFTGIFTS_KEY, routes: ['/aggregator', '/actions'] };
      if (env.SWIFTGIFTS_KEY && url.searchParams.get('check') === '1') {
        const res = await forward(env, 'actions', { page: 0, limit: 1 }, { type: 'listing' });
        out.upstream = res.status === 200 ? 'ok' : JSON.parse(res.text).error;
        out.ok = res.status === 200;
      }
      return json(out, 200, cors);
    }

    const route = path === '/aggregator' ? 'aggregator' : path === '/actions' ? 'actions' : null;
    if (!route) return json({ error: 'not_found' }, 404, cors);
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { ...cors, Allow: 'POST, OPTIONS' });
    if (!env.SWIFTGIFTS_KEY) return json({ error: 'key_missing' }, 503, cors);

    const text = await request.text();
    if (text.length > 4096) return json({ error: 'body_too_large' }, 413, cors);
    let b = {};
    if (text.trim()) {
      try {
        b = JSON.parse(text);
      } catch {
        return json({ error: 'bad_json' }, 400, cors);
      }
    }
    if (!isObj(b)) return json({ error: 'bad_json' }, 400, cors);

    const { query, body } = route === 'aggregator' ? aggregatorRequest(url, b) : actionsRequest(url, b);
    const res = await forward(env, route, query, body);
    const headers = { ...cors, 'X-Proxy-Cache': res.stale ? 'stale' : res.cached ? 'hit' : 'miss' };
    if (res.status === 429) headers['Retry-After'] = String(JSON.parse(res.text).retry_after ?? 5);
    return new Response(res.text, {
      status: res.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
    });
  },
};
