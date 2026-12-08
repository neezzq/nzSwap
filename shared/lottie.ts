// Recognising an upgraded gift's model, pattern and backdrop from its animation.
//
// nft.fragment.com/gift/<slug>.lottie.json is one lottie per NFT: asset "G" holds
// the model's animation, asset "I" the pattern symbol, and the "Background" layer
// is a radial gradient in the backdrop's centre and edge colours. Models and
// symbols are recognised by a fingerprint of their shapes and fill colours,
// computed the same way for the per-model and per-symbol lotties that
// api.changes.tg serves (thanks to @GiftChanges for this API).

interface Layer {
  ty?: number;
  nm?: string;
  refId?: string;
  shapes?: unknown[];
}

interface Asset {
  id: string;
  layers?: Layer[];
}

export interface Lottie {
  layers: Layer[];
  assets?: Asset[];
}

/** Two 32-bit FNV-1a variants, enough to tell a gift's models and symbols apart. */
function hash(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

const isNums = (x: unknown): x is number[] => Array.isArray(x) && typeof x[0] === 'number';

/** Path vertices (rounded) and static fill/stroke colours, in drawing order. */
function features(layers: Layer[], assets: Asset[] | undefined): string[] {
  const out: string[] = [];
  const byId = new Map((assets ?? []).map((a) => [a.id, a]));
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) {
      for (const v of x) walk(v);
      return;
    }
    if (!x || typeof x !== 'object') return;
    const o = x as Record<string, any>;
    if (o.ty === 'sh' && o.ks) {
      const k = o.ks.k;
      const v = Array.isArray(k) ? (k[0]?.s?.[0]?.v ?? k[0]?.s?.v) : k?.v;
      if (Array.isArray(v)) out.push(v.map((p: number[]) => p.map((n) => Math.round(n)).join(',')).join(';'));
      return;
    }
    if ((o.ty === 'fl' || o.ty === 'st') && isNums(o.c?.k)) out.push('c' + o.c.k.slice(0, 3).map((n: number) => Math.round(n * 255)).join(','));
    if ((o.ty === 'gf' || o.ty === 'gs') && isNums(o.g?.k?.k)) out.push('g' + o.g.k.k.map((n: number) => Math.round(n * 255)).join(','));
    for (const key of Object.keys(o)) walk(o[key]);
  };
  const visit = (ls: Layer[], depth: number) => {
    for (const l of ls) {
      const sub = l.ty === 0 && l.refId ? byId.get(l.refId)?.layers : undefined;
      if (sub && depth < 8) visit(sub, depth + 1);
      else walk(l.shapes ?? []);
    }
  };
  visit(layers, 0);
  return out;
}

/** Fingerprint of a whole lottie (a model or symbol file from api.changes.tg). */
export function fingerprint(lottie: Lottie): string {
  return hash(features(lottie.layers, lottie.assets).join('|'));
}

export interface NftLottieInfo {
  /** Fingerprint of the model animation. */
  model: string | null;
  /** Fingerprint of the pattern symbol. */
  symbol: string | null;
  /** Backdrop centre and edge colours, "#rrggbb". */
  center: string | null;
  edge: string | null;
}

const toHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');

/** Reads an NFT's lottie from nft.fragment.com. */
export function readNftLottie(lottie: Lottie): NftLottieInfo {
  const asset = (id: string) => lottie.assets?.find((a) => a.id === id);
  const fp = (a: Asset | undefined) => (a?.layers ? hash(features(a.layers, lottie.assets).join('|')) : null);

  let center: string | null = null;
  let edge: string | null = null;
  const bg = lottie.layers.find((l) => l.nm === 'Background');
  const findGradient = (x: unknown): number[] | null => {
    if (Array.isArray(x)) {
      for (const v of x) {
        const g = findGradient(v);
        if (g) return g;
      }
      return null;
    }
    if (!x || typeof x !== 'object') return null;
    const o = x as Record<string, any>;
    if (o.ty === 'gf' && isNums(o.g?.k?.k) && o.g.k.k.length >= 8) return o.g.k.k;
    return findGradient(o.it ?? null);
  };
  const g = bg ? findGradient(bg.shapes ?? []) : null;
  if (g) {
    center = toHex(g[1], g[2], g[3]);
    edge = toHex(g[5], g[6], g[7]);
  }
  return { model: fp(asset('G')), symbol: fp(asset('I')), center, edge };
}

/** data/fp/<slug>.json: fingerprint -> name, for one gift's models and symbols. */
export interface GiftFingerprints {
  /** Changes when the gift gets new models or symbols. */
  sig: string;
  m: Record<string, string>;
  s: Record<string, string>;
}

/** Signature of a gift's model and symbol lists; the index is rebuilt when it changes. */
export function listSignature(models: string[], symbols: string[]): string {
  return `${models.length}.${symbols.length}.${hash([...models].sort().join('|') + '#' + [...symbols].sort().join('|'))}`;
}
