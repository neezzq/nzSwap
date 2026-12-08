// What each collector is doing, for /health. "ready" is kept in the database,
// so a restart does not hide lots that a finished round already collected.

import { getState, setState } from './db.ts';

export interface SourceStatus {
  enabled: boolean;
  /** True once a first full round is done: from then on the source's lots are complete. */
  ready: boolean;
  roundAt: number | null;
  progress: string | null;
  error: string | null;
}

type Source = 'telegram' | 'tonapi' | 'portals';

const load = (s: Source): SourceStatus => {
  const saved = getState<{ at: number }>(`ready:${s}`);
  return { enabled: false, ready: !!saved, roundAt: saved?.at ?? null, progress: null, error: null };
};

export const status: Record<Source, SourceStatus> = {
  telegram: load('telegram'),
  tonapi: load('tonapi'),
  portals: load('portals'),
};

/** A full round of this source is done. */
export function roundDone(s: Source) {
  const at = Date.now();
  Object.assign(status[s], { ready: true, roundAt: at, progress: null });
  setState(`ready:${s}`, { at });
}
