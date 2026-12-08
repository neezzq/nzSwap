// HTTP server: JSON API under /api and the built web app (dist/) for everything else.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { getMeta } from './catalog.ts';
import { lookup, parseQuery, recent, search, single } from './search.ts';
import { startJobs } from './jobs.ts';

const PORT = Number(process.env.PORT || 8787);
const DIST = resolve('dist');

export const CREDITS = {
  data: [
    'Thanks to @GiftChanges for this API — https://api.changes.tg (gifts, models, backdrops, patterns, pictures)',
    'NFT pages: t.me/nft',
    'Listings: Portals (portal-market.com) and Fragment (fragment.com)',
    'TON rate: tonapi.io',
  ],
};

function send(res: ServerResponse, req: IncomingMessage, status: number, body: unknown, cache = 'no-store') {
  let buf: Buffer = Buffer.from(JSON.stringify(body));
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': cache,
    'x-data-credits': 'thanks to @GiftChanges for this API (api.changes.tg)',
  };
  if (buf.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    buf = gzipSync(buf);
    headers['content-encoding'] = 'gzip';
  }
  res.writeHead(status, headers);
  res.end(buf);
}

async function readBody(req: IncomingMessage, limit = 64 * 1024): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new Error('body too large');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
  if (!existsSync(DIST)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Web app is not built. Run "npm run build", or use "npm run dev" for development.');
    return;
  }
  let file = normalize(join(DIST, decodeURIComponent(pathname)));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  const immutable = file.includes(`${DIST}/assets/`);
  res.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  try {
    if (!path.startsWith('/api/')) return serveStatic(req, res, path);

    if (path === '/api/meta') return send(res, req, 200, await getMeta(), 'public, max-age=30');
    if (path === '/api/search') return send(res, req, 200, await search(parseQuery(url.searchParams)));
    if (path === '/api/recent') {
      const p = url.searchParams;
      const get = (k: string) => p.get(k) || undefined;
      const filters = { gift: get('gift'), model: get('model'), backdrop: get('backdrop'), symbol: get('symbol') };
      return send(res, req, 200, await recent(p.get('cursor') ?? undefined, filters));
    }
    if (path === '/api/lookup') {
      const text = req.method === 'POST' ? await readBody(req) : (url.searchParams.get('q') ?? '');
      return send(res, req, 200, await lookup(text.slice(0, 20000)));
    }
    const nft = path.match(/^\/api\/nft\/([^/]+)$/);
    if (nft) {
      const item = await single(decodeURIComponent(nft[1]));
      return item ? send(res, req, 200, item) : send(res, req, 404, { error: 'not found' });
    }
    if (path === '/api/credits') return send(res, req, 200, CREDITS, 'public, max-age=3600');
    send(res, req, 404, { error: 'not found' });
  } catch (err) {
    console.error(`[api] ${path}:`, err);
    if (!res.headersSent) send(res, req, 502, { error: 'upstream error', message: (err as Error).message });
  }
});

server.listen(PORT, () => {
  console.log(`nzSwap API on http://localhost:${PORT}`);
  startJobs();
});
