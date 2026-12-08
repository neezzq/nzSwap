// Settings from the environment (.env next to docker-compose.yml).

import path from 'node:path';

const env = process.env;

const int = (v: string | undefined, def: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
};

const DATA_DIR = path.resolve(env.DATA_DIR || 'data');

export const config = {
  port: int(env.PORT, 8790),
  host: env.HOST || '0.0.0.0',
  dataDir: DATA_DIR,
  dbFile: path.join(DATA_DIR, 'market.sqlite'),
  /** Telegram session (mtcute storage). Lives outside the repository, in the data volume. */
  tgSession: path.join(DATA_DIR, 'tg-session.sqlite'),
  tgApiId: int(env.TG_API_ID, 0),
  tgApiHash: env.TG_API_HASH || '',
  /** Minimum pause between MTProto calls. */
  tgGapMs: int(env.TG_GAP_MS, 1500),
  /** tonapi.io: about 1 request per second without a key. TONAPI_KEY is optional. */
  tonapiKey: env.TONAPI_KEY || '',
  tonapiGapMs: int(env.TONAPI_GAP_MS, env.TONAPI_KEY ? 300 : 1100),
  portalsGapMs: int(env.PORTALS_GAP_MS, 700),
  origins: (
    env.ALLOWED_ORIGINS ||
    'https://neezzq.github.io,http://localhost:5173,http://localhost:4173,http://127.0.0.1:5173,http://127.0.0.1:4173'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  sources: {
    telegram: env.SOURCE_TELEGRAM !== '0',
    tonapi: env.SOURCE_TONAPI !== '0',
    portals: env.SOURCE_PORTALS !== '0',
  },
};

export const telegramConfigured = () => config.tgApiId > 0 && config.tgApiHash.length > 0;
