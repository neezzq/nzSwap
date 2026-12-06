// Colour maths for the "monochrome" filter, shared by the server and the
// static (browser-only) build: a hue histogram of a model picture and how
// much of it falls in the backdrop's colour family.

/** RGBA pixels, 4 bytes per pixel. */
export interface Pixels {
  data: ArrayLike<number>;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export const HUE_BINS = 36;
const GRAY_BIN = HUE_BINS;

function isGray(s: number, l: number) {
  return s < 0.18 || l < 0.1 || l > 0.93;
}

/** 36 hue bins (10° each) + 1 bin for grey/black/white, weights sum to 1. */
export function hueHistogram(img: Pixels): number[] {
  const bins = new Array<number>(HUE_BINS + 1).fill(0);
  let total = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3];
    if (a < 128) continue;
    const [h, s, l] = rgbToHsl(img.data[i], img.data[i + 1], img.data[i + 2]);
    const w = a / 255;
    if (isGray(s, l)) bins[GRAY_BIN] += w;
    else bins[Math.min(HUE_BINS - 1, Math.floor(h / (360 / HUE_BINS)))] += w;
    total += w;
  }
  return total ? bins.map((v) => Math.round((v / total) * 1000) / 1000) : bins;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Share (0..100) of the model's opaque pixels in the backdrop's colour family. */
export function backdropMatch(hist: number[], backdropCenterHex: string): number {
  const [h, s, l] = rgbToHsl(...hexToRgb(backdropCenterHex));
  if (isGray(s, l)) return Math.round(hist[GRAY_BIN] * 100);
  const width = 360 / HUE_BINS;
  let sum = 0;
  for (let i = 0; i < HUE_BINS; i++) {
    const center = i * width + width / 2;
    const d = Math.abs(((center - h + 540) % 360) - 180);
    if (d <= 25) sum += hist[i];
  }
  return Math.round(sum * 100);
}
