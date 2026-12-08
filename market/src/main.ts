// nzSwap lots service. Collects lots on sale from Telegram's resale market
// (MTProto), the TON blockchain (tonapi.io: Getgems, MarketApp, Fragment) and
// Portals into SQLite, and serves them with the contract of proxy/worker.js:
//
//   GET  /health        { ok, key, sources, lots }
//   POST /aggregator    lots on sale              ?page=&limit=
//   POST /actions       newest listings first     ?page=&limit=
//
// The body is JSON, usually sent as text/plain so browsers skip the preflight.

import http from 'node:http';
import { config } from './config.ts';
import { countByProvider } from './db.ts';
import { actions, aggregator } from './query.ts';
import { portalsFresh, portalsRound } from './sources/portals.ts';
import { runTelegram } from './sources/telegram.ts';
import { tonapiRound } from './sources/tonapi.ts';
import { status } from './status.ts';
import { forever, log } from './util.ts';

// ---------------------------------------------------------------- collectors

if (config.sources.portals) {
  status.portals.enabled = true;
  void forever('portals', portalsFresh);
  void forever('portals', portalsRound);
}
if (config.sources.tonapi) {
  status.tonapi.enabled = true;
  void forever('tonapi', tonapiRound);
}
if (config.sources.telegram) void runTelegram();

/**
 * The web app switches to this service when `key` is true. That waits for the
 * sources that replace what the browser reads by itself (Portals; on-chain
 * lots); Telegram may still be on its first sweep, which answers mark partial.
 */
function ready(): boolean {
  return (!status.portals.enabled || status.portals.ready) && (!status.tonapi.enabled || status.tonapi.ready);
}

// ---------------------------------------------------------------- http

function send(res: http.ServerResponse, code: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

function readBody(req: http.IncomingMessage, max: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        resolve(null);
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const origin = req.headers.origin;
  const cors: Record<string, string> = { Vary: 'Origin' };
  if (origin) {
    if (!config.origins.includes(origin)) return send(res, 403, { error: 'origin_not_allowed' }, cors);
    cors['Access-Control-Allow-Origin'] = origin;
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...cors,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }

  const path = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (path === '/' || path === '/health') {
      return send(
        res,
        200,
        { ok: true, key: ready(), routes: ['/aggregator', '/actions'], sources: status, lots: countByProvider() },
        cors,
      );
    }
    const route = path === '/aggregator' ? aggregator : path === '/actions' ? actions : null;
    if (!route) return send(res, 404, { error: 'not_found' }, cors);
    if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' }, { ...cors, Allow: 'POST, OPTIONS' });
    const text = await readBody(req, 4096);
    if (text == null) return send(res, 413, { error: 'body_too_large' }, cors);
    let body: unknown = {};
    if (text.trim()) {
      try {
        body = JSON.parse(text);
      } catch {
        return send(res, 400, { error: 'bad_json' }, cors);
      }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'bad_json' }, cors);
    return send(res, 200, route(url.searchParams, body as Record<string, unknown>), cors);
  } catch (e) {
    log('http', 'error:', e instanceof Error ? e.message : e);
    return send(res, 500, { error: 'internal' }, cors);
  }
});

server.listen(config.port, config.host, () => log('http', `listening on ${config.host}:${config.port}`));

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    log('main', `${sig}: stopping`);
    server.close();
    process.exit(0);
  });
}
